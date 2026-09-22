"""In-memory visual fixtures only; never imported by the production app."""
from copy import deepcopy
from datetime import datetime, timezone
import threading
import time

from flask import jsonify, request, session

from core.alert_engine import advance, event
from core.alert_store import serialize, validate_filters, validate_rules
from core.ranges import RANGES

_lock = threading.Lock()
_rules = [dict(metric=m, enabled=True, trigger_seconds=60, recovery_seconds=30,
               version=1, updated_at=None, updated_by=None, range=r) for m, r in RANGES.items()]
_records = {}


def _sample(alert_id, metric, value, ago, recovered=False):
    state = {}
    rule = next(r for r in _rules if r['metric'] == metric)
    start = time.time() - ago
    for offset in (0, 20, 40, 60):
        state, changed, _ = advance(state, value, start + offset, start + offset, rule)
    record = changed[0]
    record['id'] = alert_id
    if recovered:
        record.update(status='recovered', recovered_at=start + 600, current_state='good', current_value=60)
        event(record, 'recovered', start + 600)
    _records[alert_id] = record


_sample(1, 'temp', 38.6, 1500)
_sample(2, 'soil_humi', 36.8, 900)
_sample(3, 'air_humi', 40, 7200, recovered=True)


def fixture():
    if not request.path.startswith('/api/alerts'):
        return None
    with _lock:
        return _respond()


def _respond():
    path = request.path.removeprefix('/api/alerts')
    now = time.time()
    for record in _records.values():
        if record['status'] == 'active':
            record['last_seen_at'] = record['last_received_at'] = now
    try:
        if request.method in ('POST', 'PUT') and request.headers.get('X-Alert-CSRF') != 'preview-alert-token':
            return jsonify(code=403, message='预览验证失败'), 403
        if path == '/summary':
            return jsonify(code=0, data=dict(unconfirmed=sum(r['acknowledged_at'] is None for r in _records.values()),
                active_metrics=sorted({r['metric'] for r in _records.values() if r['status'] == 'active'}), csrf_token='preview-alert-token'))
        if path == '/rules':
            if request.method == 'PUT':
                items = validate_rules((request.get_json(silent=True) or {}).get('rules'))
                if any(next(r for r in _rules if r['metric'] == item['metric'])['version'] != item['version'] for item in items):
                    return jsonify(code=409, message='规则已更新，请刷新'), 409
                for item in items:
                    row = next(r for r in _rules if r['metric'] == item['metric'])
                    if any(row[k] != item[k] for k in ('enabled', 'trigger_seconds', 'recovery_seconds')):
                        row.update(item, version=row['version'] + 1, updated_by=session.get('username'),
                                   updated_at=datetime.now(timezone.utc).isoformat())
            return jsonify(code=0, data=dict(rules=_rules, csrf_token='preview-alert-token'))
        if path == '':
            filters = validate_filters(request.args)
            records = list(_records.values())
            for key in ('status', 'metric', 'level'):
                if filters[key] and filters[key] != 'all':
                    records = [r for r in records if r[key] == filters[key]]
            if filters['unconfirmed'] == 'true':
                records = [r for r in records if r['acknowledged_at'] is None]
            if filters['start']:
                records = [r for r in records if r['started_at'] >= filters['start'].timestamp()]
            if filters['end']:
                records = [r for r in records if r['started_at'] <= filters['end'].timestamp()]
            records.sort(key=lambda r: (r['status'] == 'active', r['level'] == 'critical', r['started_at']), reverse=True)
            offset = (filters['page'] - 1) * filters['page_size']
            return jsonify(code=0, data=dict(items=[serialize(r, details=False) for r in records[offset:offset + filters['page_size']]],
                                            total=len(records), page=filters['page'], page_size=filters['page_size']))
        parts = path.strip('/').split('/')
        record = _records.get(int(parts[0]))
        if not record:
            return jsonify(code=404, message='告警不存在'), 404
        if len(parts) == 2 and parts[1] == 'ack' and request.method == 'POST':
            data = request.get_json(silent=True) or {}
            if data.get('version') != record['version']:
                return jsonify(code=409, message='告警已升级，请刷新后确认'), 409
            if record['acknowledged_at'] is None:
                record.update(acknowledged_at=now, acknowledged_by=session.get('username'), note=data.get('note', ''))
                event(record, 'acknowledged', now, record['acknowledged_by'], record['note'])
        return jsonify(code=0, data=serialize(deepcopy(record)))
    except (ValueError, TypeError) as exc:
        return jsonify(code=400, message=str(exc)), 400
