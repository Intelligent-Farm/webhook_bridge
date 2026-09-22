"""Shared alert center API; all routes require the existing login session."""
from functools import wraps
import hashlib
import hmac

from flask import Blueprint, current_app, jsonify, request, session

from core import alert_store as store
from core.sse import broadcast_alerts

alerts_bp = Blueprint('alerts', __name__)


def csrf_token():
    # Stable across concurrent initial GETs; do not race to rotate a session cookie.
    return session.get('alert_csrf') or hmac.new(
        str(current_app.secret_key).encode(), f"alerts:{session['user_id']}".encode(), hashlib.sha256).hexdigest()


def endpoint(write=False):
    def decorate(fn):
        @wraps(fn)
        def wrapped(*args, **kwargs):
            if not session.get('user_id'):
                return jsonify(code=401, message='请先登录'), 401
            if write and not hmac.compare_digest(request.headers.get('X-Alert-CSRF', ''), csrf_token()):
                return jsonify(code=403, message='页面验证已失效，请刷新后重试'), 403
            try:
                return jsonify(code=0, data=fn(*args, **kwargs))
            except ValueError as exc:
                return jsonify(code=400, message=str(exc)), 400
            except store.NotFound as exc:
                return jsonify(code=404, message=str(exc)), 404
            except store.Conflict as exc:
                return jsonify(code=409, message=str(exc)), 409
            except Exception:
                current_app.logger.exception('Alert operation failed')
                return jsonify(code=503, message='告警服务暂不可用，请稍后重试'), 503
        return wrapped
    return decorate


def body():
    value = request.get_json(silent=True)
    if not isinstance(value, dict):
        raise ValueError('请求体必须是 JSON 对象')
    return value


@alerts_bp.get('')
@endpoint()
def list_records():
    return store.list_alerts(store.validate_filters(request.args))


@alerts_bp.get('/summary')
@endpoint()
def get_summary():
    return {**store.summary(), 'csrf_token': csrf_token()}


@alerts_bp.get('/rules')
@endpoint()
def get_rules():
    return dict(rules=store.get_rules(), csrf_token=csrf_token())


@alerts_bp.put('/rules')
@endpoint(write=True)
def save_rules():
    items = store.validate_rules(body().get('rules'))
    result = store.update_rules(items, session['user_id'], session.get('username', '用户'))
    broadcast_alerts([])
    return dict(rules=result, csrf_token=csrf_token())


@alerts_bp.get('/<int:alert_id>')
@endpoint()
def get_detail(alert_id):
    return store.detail(alert_id)


@alerts_bp.post('/<int:alert_id>/ack')
@endpoint(write=True)
def acknowledge(alert_id):
    data = body()
    version, note = data.get('version'), data.get('note', '')
    if type(version) is not int or version < 1:
        raise ValueError('告警版本无效，请刷新后重试')
    if not isinstance(note, str) or len(note) > 1000:
        raise ValueError('处理备注最多 1000 字')
    result = store.acknowledge(alert_id, version, note.strip(), session['user_id'], session.get('username', '用户'))
    broadcast_alerts([])
    return result
