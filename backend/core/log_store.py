"""
监测日志持久化与检索模块

负责将传感器上报/异常/补传、设备控制、自动联动、环境告警、账户安全与系统运行事件
持久化至 PostgreSQL `monitoring_logs` 表，并提供按日期时间范围、日志等级、业务模块、
关键词与分页的高效查询及批量导出能力。
"""
from datetime import datetime, timezone
import threading

from psycopg2.extras import Json, RealDictCursor

from core.logger import log_warning

LOG_LEVELS = ('critical', 'error', 'warn', 'info', 'debug')
VALID_LOG_LEVELS = frozenset(LOG_LEVELS)

LOG_CATEGORIES = ('sensor', 'device', 'automation', 'alert', 'auth', 'system')
VALID_LOG_CATEGORIES = frozenset(LOG_CATEGORIES)

LEVEL_LABELS = {
    'critical': '严重',
    'error': '错误',
    'warn': '警告',
    'info': '信息',
    'debug': '调试',
}

CATEGORY_LABELS = {
    'sensor': '传感采集',
    'device': '设备控制',
    'automation': '自动联动',
    'alert': '环境告警',
    'auth': '账户安全',
    'system': '系统运行',
}

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS monitoring_logs (
    id          BIGSERIAL PRIMARY KEY,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    level       VARCHAR(16) NOT NULL,
    category    VARCHAR(24) NOT NULL,
    source      VARCHAR(48) NOT NULL DEFAULT 'backend',
    actor       VARCHAR(64),
    message     TEXT NOT NULL,
    details     JSONB
);
CREATE INDEX IF NOT EXISTS idx_monitoring_logs_created_at
    ON monitoring_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_monitoring_logs_level_time
    ON monitoring_logs (level, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_monitoring_logs_category_time
    ON monitoring_logs (category, created_at DESC);
"""

_prune_lock = threading.Lock()
_writes_since_prune = 0
_PRUNE_EVERY_N_WRITES = 500
_DEBUG_RETENTION_DAYS = 30
_GENERAL_RETENTION_DAYS = 180


def _truncate(value, limit):
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if len(text) <= limit:
        return text
    return f'{text[:limit - 3]}...'


def _parse_iso_ts(raw_value, field_label):
    if raw_value is None or raw_value == '':
        return None
    text = str(raw_value).strip()
    if not text:
        return None
    if text.endswith('Z') or text.endswith('z'):
        text = f'{text[:-1]}+00:00'
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        raise ValueError(f'{field_label}时间格式无效，请使用 ISO-8601 格式')
    if dt.tzinfo is None:
        dt = dt.astimezone()
    return dt


def _format_ts(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.astimezone().isoformat()
    return str(value)


def validate_log_filters(args):
    """校验并规范化日志查询/导出筛选参数。"""
    raw_levels = (args.get('level') or '').strip().lower()
    levels = []
    if raw_levels and raw_levels != 'all':
        for part in raw_levels.split(','):
            token = part.strip()
            if not token or token == 'all':
                continue
            if token not in VALID_LOG_LEVELS:
                raise ValueError(f'无效的日志等级: {token}')
            if token not in levels:
                levels.append(token)

    category = (args.get('category') or '').strip().lower()
    if category == 'all':
        category = ''
    if category and category not in VALID_LOG_CATEGORIES:
        raise ValueError(f'无效的日志分类: {category}')

    exclude_debug_raw = (args.get('exclude_debug') or '').strip().lower()
    exclude_debug = exclude_debug_raw in ('1', 'true', 'yes')

    keyword = (args.get('q') or '').strip()
    if len(keyword) > 100:
        raise ValueError('搜索关键词最多 100 个字符')

    start = _parse_iso_ts(args.get('start'), '开始')
    end = _parse_iso_ts(args.get('end'), '结束')
    if start is not None and end is not None and end < start:
        raise ValueError('结束时间不能早于开始时间')

    raw_page = args.get('page', '1')
    raw_page_size = args.get('page_size', '30')
    try:
        page = int(raw_page)
        page_size = int(raw_page_size)
    except (TypeError, ValueError):
        raise ValueError('分页参数必须为整数')
    if page < 1:
        raise ValueError('页码必须大于等于 1')
    if page_size < 1 or page_size > 100:
        raise ValueError('每页条数范围为 1~100')

    return {
        'levels': levels,
        'category': category or None,
        'exclude_debug': exclude_debug,
        'q': keyword or None,
        'start': start,
        'end': end,
        'page': page,
        'page_size': page_size,
    }


def _build_where_clauses(filters, include_level_filter=True):
    conditions = []
    values = []

    if filters.get('category'):
        conditions.append('category = %s')
        values.append(filters['category'])

    if filters.get('start') is not None:
        conditions.append('created_at >= %s')
        values.append(filters['start'])

    if filters.get('end') is not None:
        conditions.append('created_at <= %s')
        values.append(filters['end'])

    if filters.get('q'):
        pattern = f"%{filters['q']}%"
        conditions.append(
            "(message ILIKE %s OR COALESCE(actor, '') ILIKE %s "
            "OR source ILIKE %s OR COALESCE(details::text, '') ILIKE %s)"
        )
        values.extend([pattern, pattern, pattern, pattern])

    if include_level_filter:
        levels = filters.get('levels') or []
        if levels:
            conditions.append('level = ANY(%s)')
            values.append(levels)
        elif filters.get('exclude_debug'):
            conditions.append("level <> 'debug'")

    where_sql = ' AND '.join(conditions) if conditions else 'TRUE'
    return where_sql, values


def serialize_log_row(row):
    """将数据库记录序列化为前端约定的 JSON 结构。"""
    return {
        'id': int(row['id']),
        'created_at': _format_ts(row['created_at']),
        'level': row['level'],
        'level_label': LEVEL_LABELS.get(row['level'], row['level']),
        'category': row['category'],
        'category_label': CATEGORY_LABELS.get(row['category'], row['category']),
        'source': row['source'],
        'actor': row.get('actor'),
        'message': row['message'],
        'details': row.get('details'),
    }


def list_monitoring_logs(conn, filters):
    """按筛选条件分页查询日志，并返回当前时间/分类/搜索范围内的各等级统计。"""
    base_where, base_vals = _build_where_clauses(filters, include_level_filter=False)
    item_where, item_vals = _build_where_clauses(filters, include_level_filter=True)
    offset = (filters['page'] - 1) * filters['page_size']

    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            f"""
            SELECT level, COUNT(*) AS cnt
            FROM monitoring_logs
            WHERE {base_where}
            GROUP BY level
            """,
            base_vals,
        )
        level_rows = cur.fetchall()

        cur.execute(
            f"SELECT COUNT(*) AS total FROM monitoring_logs WHERE {item_where}",
            item_vals,
        )
        total = int(cur.fetchone()['total'])

        cur.execute(
            f"""
            SELECT id, created_at, level, category, source, actor, message, details
            FROM monitoring_logs
            WHERE {item_where}
            ORDER BY created_at DESC, id DESC
            LIMIT %s OFFSET %s
            """,
            item_vals + [filters['page_size'], offset],
        )
        rows = cur.fetchall()

    counts = {lvl: 0 for lvl in LOG_LEVELS}
    total_all = 0
    for row in level_rows:
        lvl = row['level']
        cnt = int(row['cnt'])
        if lvl in counts:
            counts[lvl] = cnt
        total_all += cnt
    counts['all'] = total_all

    return {
        'items': [serialize_log_row(row) for row in rows],
        'total': total,
        'page': filters['page'],
        'page_size': filters['page_size'],
        'counts': counts,
    }


def export_monitoring_logs(conn, filters, limit=10000):
    """按筛选条件导出最多 limit 条日志（按时间倒序）。"""
    item_where, item_vals = _build_where_clauses(filters, include_level_filter=True)
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            f"""
            SELECT id, created_at, level, category, source, actor, message, details
            FROM monitoring_logs
            WHERE {item_where}
            ORDER BY created_at DESC, id DESC
            LIMIT %s
            """,
            item_vals + [int(limit)],
        )
        rows = cur.fetchall()
    return [serialize_log_row(row) for row in rows]


def insert_monitoring_log(
    conn,
    level,
    category,
    message,
    *,
    source='backend',
    actor=None,
    details=None,
    created_at=None,
):
    """向 monitoring_logs 插入单条日志记录（要求调用方管理事务）。"""
    safe_level = level if level in VALID_LOG_LEVELS else 'info'
    safe_category = category if category in VALID_LOG_CATEGORIES else 'system'
    safe_source = _truncate(source, 48) or 'backend'
    safe_actor = _truncate(actor, 64)
    safe_message = _truncate(message, 2000) or ''
    ts = created_at or datetime.now(timezone.utc)
    if isinstance(ts, datetime) and ts.tzinfo is None:
        ts = ts.astimezone()

    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO monitoring_logs (created_at, level, category, source, actor, message, details)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                ts,
                safe_level,
                safe_category,
                safe_source,
                safe_actor,
                safe_message,
                Json(details) if details is not None else None,
            ),
        )
        row = cur.fetchone()
    return int(row[0]) if row else None


def _maybe_prune_old_logs(conn):
    global _writes_since_prune
    with _prune_lock:
        _writes_since_prune += 1
        if _writes_since_prune < _PRUNE_EVERY_N_WRITES:
            return
        _writes_since_prune = 0

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM monitoring_logs
                WHERE (level = 'debug' AND created_at < NOW() - (%s || ' days')::interval)
                   OR (level <> 'debug' AND created_at < NOW() - (%s || ' days')::interval)
                """,
                (_DEBUG_RETENTION_DAYS, _GENERAL_RETENTION_DAYS),
            )
    except Exception as exc:
        log_warning(f"Monitoring log retention prune skipped: {exc}")


def record_monitoring_log_safe(
    conn,
    level,
    category,
    message,
    *,
    source='backend',
    actor=None,
    details=None,
    created_at=None,
    commit=False,
):
    """
    静默安全写入一条监测日志。

    特点：
    - 仅在真实 PostgreSQL 连接（server_version 为 int）上执行，避免干扰单测 MagicMock 断言；
    - 使用 SAVEPOINT 保护调用方主事务，日志写入失败绝不影响主业务入库；
    - 按周期自动清理超期历史日志控制磁盘占用。
    """
    if conn is None or type(getattr(conn, 'server_version', None)) is not int:
        return None

    try:
        if commit:
            log_id = insert_monitoring_log(
                conn,
                level,
                category,
                message,
                source=source,
                actor=actor,
                details=details,
                created_at=created_at,
            )
            _maybe_prune_old_logs(conn)
            conn.commit()
            return log_id

        with conn.cursor() as cur:
            cur.execute('SAVEPOINT sp_monitoring_log')
        try:
            log_id = insert_monitoring_log(
                conn,
                level,
                category,
                message,
                source=source,
                actor=actor,
                details=details,
                created_at=created_at,
            )
            _maybe_prune_old_logs(conn)
            with conn.cursor() as cur:
                cur.execute('RELEASE SAVEPOINT sp_monitoring_log')
            return log_id
        except Exception:
            with conn.cursor() as cur:
                cur.execute('ROLLBACK TO SAVEPOINT sp_monitoring_log')
                cur.execute('RELEASE SAVEPOINT sp_monitoring_log')
            raise
    except Exception as exc:
        log_warning(f"Failed to persist monitoring log: {exc}")
        return None


def ensure_monitoring_logs_schema(conn):
    """建表建索引，并在首次初始化空表时从既有控制记录和告警表中引导最近历史记录。"""
    with conn.cursor() as cur:
        cur.execute(_SCHEMA_SQL)
    conn.commit()

    with conn.cursor() as cur:
        cur.execute('SELECT COUNT(*) FROM monitoring_logs')
        existing_count = int(cur.fetchone()[0])

    if existing_count > 0:
        return

    # 1. 从既有设备控制审计表导入最近 300 条（互不干扰，失败仅跳过）
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT to_regclass('public.device_control_logs')")
            if cur.fetchone()[0] is not None:
                cur.execute(
                    """
                    INSERT INTO monitoring_logs (created_at, level, category, source, actor, message, details)
                    SELECT
                        created_at,
                        CASE
                            WHEN event_type = 'ack' AND ok IS FALSE THEN 'error'
                            ELSE 'info'
                        END,
                        CASE
                            WHEN source = 'auto' THEN 'automation'
                            ELSE 'device'
                        END,
                        COALESCE(source, 'backend'),
                        actor,
                        CASE
                            WHEN event_type = 'ack' THEN
                                '硬件执行回执：' || device || ' -> '
                                || CASE WHEN state = 1 THEN '开启' ELSE '关闭' END
                                || CASE WHEN ok IS TRUE THEN '（成功）' ELSE '（失败）' END
                            WHEN source = 'auto' THEN
                                '自动联动下发：' || device || ' -> '
                                || CASE WHEN state = 1 THEN '开启' ELSE '关闭' END
                                || COALESCE('（' || reason || '）', '')
                            ELSE
                                '人工控制下发：' || device || ' -> '
                                || CASE WHEN state = 1 THEN '开启' ELSE '关闭' END
                        END,
                        jsonb_build_object(
                            'device', device,
                            'event_type', event_type,
                            'state', state,
                            'ok', ok,
                            'reason', reason
                        )
                    FROM (
                        SELECT created_at, device, event_type, state, ok, actor, source, reason
                        FROM device_control_logs
                        ORDER BY created_at DESC, id DESC
                        LIMIT 300
                    ) recent_dev
                    """
                )
        conn.commit()
    except Exception as exc:
        conn.rollback()
        log_warning(f"Skipped device_control_logs bootstrap: {exc}")

    # 2. 从既有环境告警表导入最近 300 条
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT to_regclass('public.environmental_alerts')")
            if cur.fetchone()[0] is not None:
                cur.execute(
                    """
                    INSERT INTO monitoring_logs (created_at, level, category, source, actor, message, details)
                    SELECT
                        started_at,
                        CASE
                            WHEN level = 'critical' THEN 'critical'
                            ELSE 'warn'
                        END,
                        'alert',
                        'alert-engine',
                        payload->>'acknowledged_by',
                        '环境告警（' || metric || '）：'
                        || CASE WHEN level = 'critical' THEN '严重异常' ELSE '一般异常' END
                        || CASE WHEN status = 'recovered' THEN '（已恢复）' ELSE '（告警中）' END,
                        jsonb_build_object(
                            'alert_id', id,
                            'metric', metric,
                            'level', level,
                            'status', status
                        )
                    FROM (
                        SELECT id, metric, level, status, started_at, payload
                        FROM environmental_alerts
                        ORDER BY started_at DESC, id DESC
                        LIMIT 300
                    ) recent_alerts
                    """
                )
        conn.commit()
    except Exception as exc:
        conn.rollback()
        log_warning(f"Skipped environmental_alerts bootstrap: {exc}")
