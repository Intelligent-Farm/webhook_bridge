"""
智能阈值联动路由模块

提供手动/自动控制模式切换与带回差/滞回防抖的阈值联动规则管理接口。

路由列表（注册于 /api/automation 前缀下）:
    GET    /api/automation                 - 获取当前控制模式与全部联动规则
    PUT    /api/automation/mode            - 切换手动（manual）/ 自动（auto）模式
    PUT    /api/automation/rules           - 批量校验并保存联动规则
    POST   /api/automation/rules           - 新增自定义联动规则
    DELETE /api/automation/rules/<rule_id> - 删除联动规则
"""
import threading
from flask import Blueprint, jsonify, request, session

from core.automation_store import (
    create_automation_rule,
    delete_automation_rule,
    fetch_automation_config,
    save_automation_rules,
    update_automation_mode,
)
from core.db import get_db
from core.device_control import publish_edge_rules
from core.log_store import record_monitoring_log_safe
from core.logger import log_error, log_info, log_warning
from core.sse import broadcast_automation_update

automation_bp = Blueprint('automation', __name__)
_edge_sync_lock = threading.Lock()


def _sync_edge_rules_safe(data: dict) -> None:
    """Best-effort retained MQTT push so gateway persists latest rules into W25Q64."""
    try:
        payload = publish_edge_rules(data.get('mode', 'manual'), data.get('rules', []))
        log_info(f"Synced edge automation rules to MQTT ({len(payload)} bytes)")
    except Exception as exc:
        log_warning(f"Failed to sync edge automation rules to MQTT: {exc}")


@automation_bp.route('', methods=['GET'])
def get_automation():
    """Return global control mode and all threshold automation rules."""
    try:
        conn = get_db()
        data = fetch_automation_config(conn)
        return jsonify({'code': 0, 'data': data}), 200
    except Exception as exc:
        log_error(f"Error in GET /api/automation: {exc}")
        return jsonify({'code': 500, 'message': '读取智能联动配置失败'}), 500


@automation_bp.route('/mode', methods=['PUT'])
def set_automation_mode():
    """Switch between manual and auto control modes."""
    if not request.is_json:
        return jsonify({'code': 400, 'message': '请求体必须是 JSON'}), 400
    payload = request.get_json(silent=True) or {}
    mode = payload.get('mode')
    if mode not in ('manual', 'auto'):
        return jsonify({'code': 400, 'message': '模式仅支持 manual（手动）或 auto（自动）'}), 400

    actor = session.get('username')
    with _edge_sync_lock:
        try:
            conn = get_db()
            data = update_automation_mode(conn, mode, actor=actor)
            record_monitoring_log_safe(
                conn,
                'info',
                'automation',
                f"控制模式切换为{'自动联动' if mode == 'auto' else '手动控制'}",
                source='web-api',
                actor=actor,
                details={'mode': mode},
            )
            conn.commit()
        except Exception as exc:
            log_error(f"Error in PUT /api/automation/mode: {exc}")
            return jsonify({'code': 500, 'message': '切换控制模式失败'}), 500

        broadcast_automation_update({
            'mode': data['mode'],
            'updated_at': data['updated_at'],
            'updated_by': data['updated_by'],
        })
        _sync_edge_rules_safe(data)
    log_info(f"Automation mode switched to {mode} by {actor}")
    return jsonify({'code': 0, 'message': '模式已更新', 'data': data}), 200


@automation_bp.route('/rules', methods=['PUT'])
def put_automation_rules():
    """Validate and save all automation rules."""
    if not request.is_json:
        return jsonify({'code': 400, 'message': '请求体必须是 JSON'}), 400
    payload = request.get_json(silent=True)
    rules = payload.get('rules') if isinstance(payload, dict) else None
    actor = session.get('username')

    with _edge_sync_lock:
        try:
            conn = get_db()
            data = save_automation_rules(conn, rules, actor=actor)
            record_monitoring_log_safe(
                conn,
                'info',
                'automation',
                f"批量更新智能联动规则（共 {len(data['rules'])} 条）并同步至网关",
                source='web-api',
                actor=actor,
                details={'rule_count': len(data['rules']), 'mode': data['mode']},
            )
            conn.commit()
        except ValueError as exc:
            return jsonify({'code': 400, 'message': str(exc)}), 400
        except LookupError as exc:
            return jsonify({'code': 404, 'message': str(exc)}), 404
        except Exception as exc:
            log_error(f"Error in PUT /api/automation/rules: {exc}")
            return jsonify({'code': 500, 'message': '保存联动规则失败'}), 500

        broadcast_automation_update({
            'mode': data['mode'],
            'updated_at': data['updated_at'],
            'updated_by': actor,
        })
        _sync_edge_rules_safe(data)
    log_info(f"Automation rules updated ({len(data['rules'])} rules) by {actor}")
    return jsonify({'code': 0, 'message': '规则已保存', 'data': data}), 200


@automation_bp.route('/rules', methods=['POST'])
def post_automation_rule():
    """Create one custom automation rule."""
    if not request.is_json:
        return jsonify({'code': 400, 'message': '请求体必须是 JSON'}), 400
    payload = request.get_json(silent=True)
    actor = session.get('username')

    with _edge_sync_lock:
        try:
            conn = get_db()
            created = create_automation_rule(conn, payload, actor=actor)
            data = fetch_automation_config(conn)
            record_monitoring_log_safe(
                conn,
                'info',
                'automation',
                f"新增自定义联动规则：{created['name']}（{created['metric']} -> {created['device']}）",
                source='web-api',
                actor=actor,
                details={'rule_id': created['id'], 'metric': created['metric'], 'device': created['device']},
            )
            conn.commit()
        except ValueError as exc:
            return jsonify({'code': 400, 'message': str(exc)}), 400
        except Exception as exc:
            log_error(f"Error in POST /api/automation/rules: {exc}")
            return jsonify({'code': 500, 'message': '新增联动规则失败'}), 500

        broadcast_automation_update({
            'mode': data['mode'],
            'updated_at': data['updated_at'],
            'updated_by': actor,
        })
        _sync_edge_rules_safe(data)
    log_info(f"Automation rule created: id={created['id']}, name={created['name']} by {actor}")
    return jsonify({'code': 0, 'message': '规则已创建', 'data': created, 'config': data}), 201


@automation_bp.route('/rules/<int:rule_id>', methods=['DELETE'])
def remove_automation_rule(rule_id: int):
    """Delete an automation rule by id."""
    actor = session.get('username')
    with _edge_sync_lock:
        try:
            conn = get_db()
            deleted = delete_automation_rule(conn, rule_id)
            if not deleted:
                return jsonify({'code': 404, 'message': '联动规则不存在'}), 404
            data = fetch_automation_config(conn)
            record_monitoring_log_safe(
                conn,
                'info',
                'automation',
                f"删除联动规则 #{rule_id}（剩余 {len(data['rules'])} 条）",
                source='web-api',
                actor=actor,
                details={'rule_id': rule_id, 'remaining': len(data['rules'])},
            )
            conn.commit()
        except Exception as exc:
            log_error(f"Error in DELETE /api/automation/rules/{rule_id}: {exc}")
            return jsonify({'code': 500, 'message': '删除联动规则失败'}), 500

        broadcast_automation_update({
            'mode': data['mode'],
            'updated_at': data['updated_at'],
            'updated_by': actor,
        })
        _sync_edge_rules_safe(data)
    log_info(f"Automation rule deleted: id={rule_id} by {actor}")
    return jsonify({'code': 0, 'message': '规则已删除', 'data': data}), 200
