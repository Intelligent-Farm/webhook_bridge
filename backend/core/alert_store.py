"""PostgreSQL persistence and shared, transactional alert operations.

Every writer locks the metric rule BEFORE its incident. This includes ingestion,
acknowledgement and configuration, so active state cannot overwrite a shared ack.
"""
from copy import deepcopy
from datetime import datetime, timezone
import time

from psycopg2.extras import Json, RealDictCursor

from core.db import get_db
from core.log_store import record_monitoring_log_safe
from core.ranges import RANGES
from core.alert_engine import advance, event, reset_timers, FRESHNESS_SECONDS


class Conflict(Exception):
    pass


class NotFound(Exception):
    pass


def utc(value):
    return datetime.fromtimestamp(value, timezone.utc) if value is not None else None


def iso(value):
    if value is None:
        return None
    return (value if isinstance(value, datetime) else utc(value)).isoformat()


def serialize(record, now=None, details=True):
    result = deepcopy(record)
    now = time.time() if now is None else now
    result['waiting_for_data'] = record['status'] == 'active' and (
        record['current_state'] == 'unknown'
        or now - record['last_received_at'] > FRESHNESS_SECONDS
        or now - record['last_seen_at'] > FRESHNESS_SECONDS)
    if result['waiting_for_data']:
        result['current_state'] = 'unknown'
        result['current_value'] = None
    for key in ('started_at', 'triggered_at', 'last_seen_at', 'recovered_at', 'acknowledged_at'):
        result[key] = iso(result.get(key))
    result.pop('last_received_at', None)
    if details:
        for item in result['events']:
            item['at'] = iso(item['at'])
    else:
        result.pop('events', None)
    return result


def rule_public(row):
    return {**{key: row[key] for key in ('metric', 'enabled', 'trigger_seconds', 'recovery_seconds', 'version', 'updated_by')},
            'updated_at': iso(row['updated_at']), 'range': RANGES[row['metric']]}


def validate_rules(items):
    if not isinstance(items, list) or len(items) != len(RANGES):
        raise ValueError('请提交完整的六项告警规则')
    seen = set()
    output = []
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get('metric'), str) or item['metric'] not in RANGES or item['metric'] in seen:
            raise ValueError('告警指标无效或重复')
        seen.add(item['metric'])
        if type(item.get('enabled')) is not bool:
            raise ValueError('告警开关必须为布尔值')
        for key in ('trigger_seconds', 'recovery_seconds'):
            if type(item.get(key)) is not int or not 1 <= item[key] <= 86400:
                raise ValueError('持续时间必须为 1 至 86400 秒的整数')
        if type(item.get('version')) is not int or item['version'] < 1:
            raise ValueError('规则版本无效，请刷新后重试')
        output.append({key: item[key] for key in ('metric', 'enabled', 'trigger_seconds', 'recovery_seconds', 'version')})
    return output


def validate_filters(args):
    result = {key: args.get(key) or default for key, default in
              [('status', 'all'), ('metric', None), ('level', None), ('unconfirmed', 'false')]}
    if result['status'] not in ('all', 'active', 'recovered') or result['metric'] not in (None, *RANGES) or result['level'] not in (None, 'warning', 'critical'):
        raise ValueError('告警筛选条件无效')
    if result['unconfirmed'] not in ('true', 'false'):
        raise ValueError('待确认筛选条件无效')
    for key, default, maximum in [('page', 1, 1000000), ('page_size', 20, 100)]:
        try:
            result[key] = int(args.get(key, default))
        except (ValueError, TypeError):
            raise ValueError('分页参数无效') from None
        if not 1 <= result[key] <= maximum:
            raise ValueError('分页参数超出范围')
    for key in ('start', 'end'):
        value = args.get(key)
        try:
            # Unzoned date input is interpreted as UTC; UI sends explicit offsets.
            parsed = datetime.fromisoformat(value.replace('Z', '+00:00')) if value else None
            result[key] = parsed.replace(tzinfo=timezone.utc) if parsed and parsed.tzinfo is None else parsed
        except (ValueError, TypeError, AttributeError):
            raise ValueError('日期格式无效') from None
    if result['start'] and result['end'] and result['start'] > result['end']:
        raise ValueError('开始时间不能晚于结束时间')
    return result


def _persist(cur, record):
    if record['id'] is None:
        cur.execute('''INSERT INTO environmental_alerts
            (metric,direction,level,status,started_at,acknowledged_at,payload)
            VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id''',
                    (record['metric'], record['direction'], record['level'], record['status'],
                     utc(record['started_at']), utc(record['acknowledged_at']), Json(record)))
        record['id'] = cur.fetchone()['id']
    cur.execute('''UPDATE environmental_alerts SET level=%s,status=%s,
        acknowledged_at=%s,payload=%s WHERE id=%s''',
                (record['level'], record['status'], utc(record['acknowledged_at']), Json(record), record['id']))


def process_reading(conn, reading, received_at=None):
    """Use the caller's transaction; caller publishes SSE only after commit."""
    received_at = time.time() if received_at is None else received_at
    notices = []
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute('SELECT * FROM environmental_alert_rules ORDER BY metric FOR UPDATE')
        rows = cur.fetchall()
        if len(rows) != len(RANGES):
            raise RuntimeError('告警规则未初始化，请运行 backend/init_alerts.py')
        for row in rows:
            state, updates, triggered = advance(row['state'], reading.get(row['metric']), reading.get('time'), received_at, row)
            for record in updates:
                _persist(cur, record)
            cur.execute('UPDATE environmental_alert_rules SET state=%s WHERE metric=%s', (Json(state), row['metric']))
            notices.extend({key: r[key] for key in ('id', 'metric', 'level', 'version')} for r in triggered)
    return notices


def list_alerts(filters):
    conditions, values = [], []
    for key in ('status', 'metric', 'level'):
        if filters[key] and filters[key] != 'all':
            conditions.append(f'{key}=%s')
            values.append(filters[key])
    if filters['unconfirmed'] == 'true':
        conditions.append('acknowledged_at IS NULL')
    for key, op in [('start', '>='), ('end', '<=')]:
        if filters[key]:
            conditions.append(f'started_at {op} %s')
            values.append(filters[key])
    where = ' AND '.join(conditions) or 'TRUE'
    with get_db().cursor(cursor_factory=RealDictCursor) as cur:
        # Count and rows share one statement snapshot, including an empty page.
        cur.execute(f'''WITH filtered AS (SELECT * FROM environmental_alerts WHERE {where}),
            page_rows AS (SELECT payload FROM filtered
              ORDER BY (status='active') DESC,(level='critical') DESC,started_at DESC,id DESC
              LIMIT %s OFFSET %s)
            SELECT (SELECT count(*) FROM filtered) AS total,
                   COALESCE((SELECT jsonb_agg(payload) FROM page_rows),'[]'::jsonb) AS items''',
                    values + [filters['page_size'], (filters['page'] - 1) * filters['page_size']])
        row = cur.fetchone()
    return dict(items=[serialize(r, details=False) for r in row['items']], total=row['total'],
                page=filters['page'], page_size=filters['page_size'])


def summary():
    with get_db().cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute('''SELECT count(*) FILTER (WHERE acknowledged_at IS NULL) AS unconfirmed,
            COALESCE(array_agg(DISTINCT metric) FILTER (WHERE status='active'), ARRAY[]::text[]) AS active_metrics
            FROM environmental_alerts''')
        return dict(cur.fetchone())


def detail(alert_id):
    with get_db().cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute('SELECT payload FROM environmental_alerts WHERE id=%s', (alert_id,))
        row = cur.fetchone()
    if not row:
        raise NotFound('告警不存在')
    return serialize(row['payload'])


def get_rules():
    with get_db().cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute('SELECT * FROM environmental_alert_rules ORDER BY metric')
        rows = cur.fetchall()
        if len(rows) != len(RANGES):
            raise RuntimeError('告警规则未初始化')
        return [rule_public(row) for row in rows]


def update_rules(items, actor_id, actor):
    proposed = {item['metric']: item for item in validate_rules(items)}
    conn = get_db()
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute('SELECT * FROM environmental_alert_rules ORDER BY metric FOR UPDATE')
        rows = cur.fetchall()
        if len(rows) != len(RANGES):
            raise RuntimeError('告警规则未初始化')
        if any(row['version'] != proposed[row['metric']]['version'] for row in rows):
            raise Conflict('规则已被其他用户修改，请刷新后重试')
        keys = ('enabled', 'trigger_seconds', 'recovery_seconds')
        now = datetime.now(timezone.utc)
        for row in rows:
            item = proposed[row['metric']]
            if all(row[k] == item[k] for k in keys):
                continue
            before = {k: row[k] for k in keys}
            reset_timers(row['state'])
            cur.execute('''INSERT INTO environmental_alert_rule_changes
                (metric,actor_id,actor,previous_config,next_config) VALUES (%s,%s,%s,%s,%s)''',
                        (row['metric'], actor_id, actor, Json(before), Json({k: item[k] for k in keys})))
            cur.execute('''UPDATE environmental_alert_rules SET enabled=%s,trigger_seconds=%s,
                recovery_seconds=%s,version=version+1,state=%s,updated_at=%s,updated_by=%s,updated_by_id=%s WHERE metric=%s''',
                        (item['enabled'], item['trigger_seconds'], item['recovery_seconds'], Json(row['state']), now, actor, actor_id, row['metric']))
    record_monitoring_log_safe(
        conn,
        'info',
        'alert',
        '更新环境告警触发与恢复规则配置',
        source='alert-rules',
        actor=actor,
        details={'rule_count': len(rows)},
    )
    conn.commit()
    return get_rules()


def acknowledge(alert_id, version, note, actor_id, actor):
    conn = get_db()
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute('SELECT metric FROM environmental_alerts WHERE id=%s', (alert_id,))
        found = cur.fetchone()
        if not found:
            raise NotFound('告警不存在')
        cur.execute('SELECT state FROM environmental_alert_rules WHERE metric=%s FOR UPDATE', (found['metric'],))
        state = cur.fetchone()['state']
        cur.execute('SELECT payload FROM environmental_alerts WHERE id=%s FOR UPDATE', (alert_id,))
        record = cur.fetchone()['payload']
        if record['version'] != version:
            raise Conflict('告警已升级，请刷新后重新确认')
        # Idempotent shared acknowledgement: first actor wins for this version.
        if record['acknowledged_at'] is None:
            at = time.time()
            record.update(acknowledged_at=at, acknowledged_by=actor, acknowledged_by_id=actor_id, note=note)
            event(record, 'acknowledged', at, actor, note)
            _persist(cur, record)
            if record['status'] == 'active':
                state['active'][record['direction']] = record
                cur.execute('UPDATE environmental_alert_rules SET state=%s WHERE metric=%s', (Json(state), found['metric']))
            record_monitoring_log_safe(
                conn,
                'info',
                'alert',
                f"确认环境告警 #{alert_id}" + (f"（备注：{note}）" if note else ''),
                source='alert-center',
                actor=actor,
                details={'alert_id': alert_id, 'version': version, 'metric': found['metric']},
            )
    conn.commit()
    return serialize(record)
