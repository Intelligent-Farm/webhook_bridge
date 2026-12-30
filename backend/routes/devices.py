"""
设备控制路由模块

负责单设备 MQTT 控制指令下发、EMQX 硬件执行回执（ACK）回调、
持久化设备确认状态查询与控制审计日志查询。

路由列表（注册于 /api 前缀下）:
    POST /api/devices/control  - 校验并发布单设备 MQTT 控制指令
    GET  /api/devices/status   - 查询各设备最新硬件确认状态（PostgreSQL + 内存）
    GET  /api/devices/history  - 查询服务端持久化的控制指令与 ACK 审计记录
    POST /api/control_ack      - 接收 EMQX Webhook 转发的硬件控制 ACK 回执
"""
from datetime import datetime
import json
from flask import Blueprint, jsonify, request, session

from core.automation_store import fetch_automation_mode
from core.db import get_db
from core.device_control import (
    DEVICE_NAMES,
    get_device_acks,
    publish_device_command,
    record_device_ack,
)
from core.device_control_store import (
    SOURCE_LABELS,
    VALID_LOG_SOURCES,
    fetch_device_acks,
    fetch_device_control_logs,
    save_device_ack,
    save_device_command,
)
from core.log_store import record_monitoring_log_safe
from core.logger import log_error, log_info, log_warning
from core.sse import broadcast_device_ack, broadcast_device_command

devices_bp = Blueprint('devices', __name__)


class DuplicateJsonKey(ValueError):
    """Raised when a command or ACK repeats a JSON object key."""


def _unique_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise DuplicateJsonKey(key)
        result[key] = value
    return result


def _parse_device_command(raw_body):
    try:
        data = json.loads(raw_body, object_pairs_hook=_unique_json_object)
    except (json.JSONDecodeError, DuplicateJsonKey, TypeError):
        return None
    if type(data) is not dict or set(data) != {'device', 'state'}:
        return None
    if data['device'] not in DEVICE_NAMES:
        return None
    if type(data['state']) is not int or data['state'] not in (0, 1):
        return None
    return data


def _parse_device_ack_dict(data):
    if type(data) is not dict or set(data) != {'ack', 'device', 'state', 'ok'}:
        return None
    if type(data['ack']) is not int or data['ack'] != 1:
        return None
    if data['device'] not in DEVICE_NAMES:
        return None
    if type(data['state']) is not int or data['state'] not in (0, 1):
        return None
    if type(data['ok']) is not int or data['ok'] not in (0, 1):
        return None
    return data


def _extract_device_ack(raw_body):
    try:
        envelope = json.loads(raw_body, object_pairs_hook=_unique_json_object)
    except (json.JSONDecodeError, DuplicateJsonKey, TypeError):
        return None
    if type(envelope) is not dict:
        return None
    if 'payload' in envelope:
        payload = envelope['payload']
        if isinstance(payload, str):
            try:
                payload = json.loads(payload, object_pairs_hook=_unique_json_object)
            except (json.JSONDecodeError, DuplicateJsonKey, TypeError):
                return None
    else:
        payload = envelope
    return _parse_device_ack_dict(payload)


@devices_bp.route('/devices/status', methods=['GET'])
def get_devices_status():
    """Return the latest hardware execution ACKs per device (PostgreSQL + memory)."""
    acks = {}
    try:
        conn = get_db()
        acks.update(fetch_device_acks(conn))
    except Exception as exc:
        log_warning(f"Failed to load persisted device status, using memory cache: {exc}")
    acks.update(get_device_acks())
    return jsonify({'code': 0, 'data': acks}), 200


@devices_bp.route('/devices/history', methods=['GET'])
def get_devices_history():
    """Return persisted device control command & ACK audit logs."""
    device = request.args.get('device')
    if device is not None and device != '' and device not in DEVICE_NAMES:
        return jsonify({'code': 400, 'message': '无效的设备名称'}), 400
    source = request.args.get('source')
    if source is not None and source != '' and source not in VALID_LOG_SOURCES:
        return jsonify({'code': 400, 'message': '无效的控制来源，仅支持 manual/auto/hardware'}), 400
    raw_limit = request.args.get('limit', '50')
    try:
        limit = int(raw_limit)
    except ValueError:
        return jsonify({'code': 400, 'message': 'limit 必须为整数'}), 400
    if limit < 1 or limit > 200:
        return jsonify({'code': 400, 'message': 'limit 范围为 1~200'}), 400

    try:
        conn = get_db()
        rows = fetch_device_control_logs(
            conn,
            device=device or None,
            limit=limit,
            source=source or None,
        )
        return jsonify({'code': 0, 'data': rows}), 200
    except Exception as exc:
        log_error(f"Error in /devices/history: {exc}")
        return jsonify({'code': 500, 'message': '查询控制历史失败'}), 500


@devices_bp.route('/control_ack', methods=['POST'])
def handle_control_ack():
    """Receive hardware execution ACK forwarded by EMQX webhook (farm/control/ack)."""
    raw_body = request.get_data(as_text=True)
    if not raw_body:
        log_warning("Received /control_ack request without body")
        return jsonify({'code': 400, 'message': 'No JSON data'}), 400

    ack = _extract_device_ack(raw_body)
    if ack is None:
        log_warning(f"Invalid control ACK payload: {raw_body[:200]}")
        return jsonify({'code': 400, 'message': '无效的设备控制 ACK 载荷'}), 400

    ack_at = datetime.now()
    record = record_device_ack(
        ack['device'],
        ack['state'],
        ack['ok'],
        received_at=ack_at.isoformat(timespec='seconds'),
    )
    try:
        conn = get_db()
        save_device_ack(conn, record['device'], record['state'], record['ok'], ack_at)
        record_monitoring_log_safe(
            conn,
            'info' if record['ok'] else 'error',
            'device',
            f"硬件执行回执：{record['device']} -> {'开启' if record['state'] else '关闭'}"
            f"（{'成功' if record['ok'] else '执行失败'}）",
            source='actuator',
            actor='hardware',
            details=record,
        )
        conn.commit()
    except Exception as exc:
        log_warning(f"Failed to persist device ACK: {exc}")

    broadcast_device_ack(record)
    log_info(
        f"Device control ACK received: device={record['device']}, "
        f"state={record['state']}, ok={record['ok']}"
    )
    return jsonify({'code': 0, 'message': 'success', 'data': record}), 200


@devices_bp.route('/devices/control', methods=['POST'])
def control_device():
    """Validate and publish exactly one hardware control command."""
    if not request.is_json:
        return jsonify({'code': 400, 'message': '请求体必须是 JSON'}), 400
    command = _parse_device_command(request.get_data(as_text=True))
    if command is None:
        return jsonify({
            'code': 400,
            'message': '指令格式无效；device 仅支持 fan/pump/light/valve/relay，state 仅支持数字 0 或 1',
        }), 400
    try:
        conn = get_db()
        if fetch_automation_mode(conn) == 'auto':
            record_monitoring_log_safe(
                conn,
                'warn',
                'device',
                f"人工控制被拦截（当前处于自动联动模式）：{command['device']} -> {'开启' if command['state'] else '关闭'}",
                source='web-api',
                actor=session.get('username'),
                details=command,
                commit=True,
            )
            return jsonify({
                'code': 409,
                'message': '当前为自动联动模式，请先切换为手动模式后再人工控制设备',
            }), 409
    except Exception as exc:
        try:
            get_db().rollback()
        except Exception:
            pass
        log_warning(f"Failed to verify automation mode before manual control: {exc}")
        return jsonify({
            'code': 503,
            'message': '无法确认当前控制模式，请稍后重试',
        }), 503

    cmd_at = datetime.now()
    try:
        publish_device_command(command['device'], command['state'])
    except Exception as exc:
        log_error(f"Failed to publish device command: {exc}")
        try:
            record_monitoring_log_safe(
                get_db(),
                'error',
                'device',
                f"设备指令 MQTT 发布失败：{command['device']} -> {'开启' if command['state'] else '关闭'}",
                source='mqtt-broker',
                actor=session.get('username'),
                details={**command, 'error': str(exc)},
                commit=True,
            )
        except Exception:
            pass
        return jsonify({'code': 503, 'message': '设备指令发布失败，请检查 MQTT 服务'}), 503

    actor = session.get('username')
    try:
        conn = get_db()
        save_device_command(
            conn,
            command['device'],
            command['state'],
            actor=actor,
            source='manual',
            commanded_at=cmd_at,
        )
        record_monitoring_log_safe(
            conn,
            'info',
            'device',
            f"人工控制下发：{command['device']} -> {'开启' if command['state'] else '关闭'}",
            source='manual',
            actor=actor,
            details=command,
        )
        conn.commit()
    except Exception as exc:
        log_warning(f"Failed to persist device command: {exc}")

    broadcast_device_command({
        'device': command['device'],
        'state': command['state'],
        'source': 'manual',
        'source_label': SOURCE_LABELS['manual'],
        'actor': actor,
        'reason': None,
        'created_at': cmd_at.isoformat(timespec='seconds'),
    })
    log_info(f"Device command published: device={command['device']}, state={command['state']}, source=manual")
    return jsonify({'code': 0, 'message': '指令已发布', 'data': command}), 200
