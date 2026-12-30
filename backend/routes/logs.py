"""
监测日志中心路由模块

提供分页查询（按日期时间范围、日志等级、业务模块、关键词）、
多格式导出（CSV / TXT，最高 10,000 条）与前端关键运行事件上报接口。

路由列表（注册于 /api/logs 前缀下）:
    GET  /api/logs        - 分页查询监测日志及各等级计数
    GET  /api/logs/export - 按当前筛选条件导出日志（CSV / TXT）
    POST /api/logs/client - 记录前端监测到的重要状态事件（如节点离线/恢复）
"""
import csv
import io
import json
from flask import Blueprint, Response, jsonify, request, session

from core.db import get_db
from core.log_store import (
    CATEGORY_LABELS,
    LEVEL_LABELS,
    VALID_LOG_CATEGORIES,
    VALID_LOG_LEVELS,
    export_monitoring_logs,
    insert_monitoring_log,
    list_monitoring_logs,
    validate_log_filters,
)
from core.logger import log_error

logs_bp = Blueprint('logs', __name__)


@logs_bp.route('', methods=['GET'])
def query_logs():
    """分页检索监测日志，并返回匹配时间/模块/关键词范围的各等级分布。"""
    try:
        filters = validate_log_filters(request.args)
    except ValueError as exc:
        return jsonify({'code': 400, 'message': str(exc)}), 400

    try:
        data = list_monitoring_logs(get_db(), filters)
        return jsonify({'code': 0, 'data': data}), 200
    except Exception as exc:
        log_error(f"Error in GET /api/logs: {exc}")
        return jsonify({'code': 500, 'message': '查询监测日志失败'}), 500


@logs_bp.route('/export', methods=['GET'])
def export_logs():
    """按当前筛选条件导出监测日志为 CSV 或纯文本日志文件。"""
    try:
        filters = validate_log_filters(request.args)
    except ValueError as exc:
        return jsonify({'code': 400, 'message': str(exc)}), 400

    fmt = (request.args.get('format') or 'csv').strip().lower()
    if fmt not in ('csv', 'txt'):
        return jsonify({'code': 400, 'message': '导出格式仅支持 csv 或 txt'}), 400

    try:
        rows = export_monitoring_logs(get_db(), filters, limit=10000)
    except Exception as exc:
        log_error(f"Error in GET /api/logs/export: {exc}")
        return jsonify({'code': 500, 'message': '导出监测日志失败'}), 500

    if fmt == 'txt':
        lines = []
        for item in rows:
            actor_part = f" ({item['actor']})" if item.get('actor') else ''
            detail_part = (
                f" | {json.dumps(item['details'], ensure_ascii=False)}"
                if item.get('details')
                else ''
            )
            lines.append(
                f"[{item['created_at']}] [{item['level'].upper()}] "
                f"[{item['category_label']}] [{item['source']}{actor_part}] "
                f"{item['message']}{detail_part}"
            )
        content = '\ufeff' + '\n'.join(lines)
        return Response(
            content,
            mimetype='text/plain; charset=utf-8',
            headers={'Content-Disposition': 'attachment; filename=monitoring_logs.log'},
        )

    output = io.StringIO()
    output.write('\ufeff')
    writer = csv.writer(output)
    writer.writerow(['时间', '等级', '模块', '来源', '操作人', '日志内容', '附加详情'])
    for item in rows:
        writer.writerow([
            item['created_at'] or '',
            LEVEL_LABELS.get(item['level'], item['level']),
            CATEGORY_LABELS.get(item['category'], item['category']),
            item['source'],
            item.get('actor') or '',
            item['message'],
            json.dumps(item['details'], ensure_ascii=False) if item.get('details') else '',
        ])

    return Response(
        output.getvalue(),
        mimetype='text/csv; charset=utf-8',
        headers={'Content-Disposition': 'attachment; filename=monitoring_logs.csv'},
    )


@logs_bp.route('/client', methods=['POST'])
def record_client_log():
    """接收前端上报的重要运行态事件（如节点离线判定、实时流恢复等）。"""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({'code': 400, 'message': '请求体必须是 JSON 对象'}), 400

    level = str(payload.get('level') or 'info').strip().lower()
    category = str(payload.get('category') or 'system').strip().lower()
    message = payload.get('message')
    details = payload.get('details')

    if level not in VALID_LOG_LEVELS:
        return jsonify({'code': 400, 'message': '无效的日志等级'}), 400
    if category not in VALID_LOG_CATEGORIES:
        return jsonify({'code': 400, 'message': '无效的日志分类'}), 400
    if not isinstance(message, str) or not message.strip() or len(message.strip()) > 500:
        return jsonify({'code': 400, 'message': '日志内容必须为 1~500 字文本'}), 400
    if details is not None and not isinstance(details, dict):
        return jsonify({'code': 400, 'message': 'details 必须为 JSON 对象'}), 400

    try:
        conn = get_db()
        log_id = insert_monitoring_log(
            conn,
            level,
            category,
            message.strip(),
            source='web-client',
            actor=session.get('username'),
            details=details,
        )
        conn.commit()
        return jsonify({'code': 0, 'data': {'id': log_id}}), 201
    except Exception as exc:
        log_error(f"Error in POST /api/logs/client: {exc}")
        return jsonify({'code': 500, 'message': '保存日志失败'}), 500
