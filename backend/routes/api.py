"""
API 路由模块

负责传感器数据的接收、存储、查询、导出和实时推送，是整个智能农场系统的数据核心接口。

核心功能:
    - 数据接收: 通过 Webhook 接收 EMQX 转发的传感器数据
    - 数据存储: 将传感器数据持久化到 PostgreSQL 数据库
    - 实时推送: 通过 SSE (Server-Sent Events) 向前端推送实时数据
    - 数据查询: 提供最新数据、统计数据、趋势数据等查询接口
    - 数据导出: 支持将传感器数据导出为 CSV 文件

路由列表:
    POST /api/sensor_data   - 接收传感器数据(EMQX Webhook)
    GET  /api/stream        - SSE 实时数据流
    GET  /api/latest        - 获取最新一条传感器数据
    GET  /api/stats         - 获取最近24小时统计数据
    GET  /api/export        - 导出传感器数据为 CSV
    GET  /api/trend         - 获取历史趋势数据

数据流向:
    EMQX Broker → /api/sensor_data → PostgreSQL → SSE → 前端 Dashboard
"""
from flask import Blueprint, request, jsonify, Response
import json
import threading
import time
import traceback
import queue
import csv
import io
import psycopg2
from datetime import datetime

from core.logger import log_info, log_warning, log_error
from core.db import get_db
from core.sse import add_sse_client, remove_sse_client, broadcast_sse, broadcast_alerts, sse_clients
from core.alert_store import process_reading
from core.alert_engine import finite_number
from core.automation_store import process_automation_for_reading
from core.log_store import record_monitoring_log_safe
from core.sensor_health import (
    SENSOR_HEALTH_ALL,
    SENSOR_HEALTH_BH1750,
    SENSOR_HEALTH_JW01,
    SENSOR_HEALTH_PH4052,
    SENSOR_HEALTH_SH393,
    SENSOR_HEALTH_SHT30,
    healthy_metric_sql,
    mask_faulted_metrics,
    parse_health_mask,
)
from core.ranges import RANGES
from core.trend_service import (
    normalize_timezone_bounds,
    parse_iso_datetime,
    parse_trend_fields,
    query_bucketed_trend,
    query_live_trend,
    resolve_custom_interval,
    resolve_preset_window,
)

# 创建 API 蓝图，注册到 Flask 应用
api_bp = Blueprint('api', __name__)

# 历史缓存补传判定阈值（秒）：采集时间落后服务器当前时间超过 15 秒即视为网关离线补传记录
BACKFILL_LAG_SECONDS = 15.0

_ingest_lock = threading.Lock()
_ingest_state = {
    'last_ingest_unix': None,
    'last_ingest_at': None,
    'last_backfill_unix': None,
    'last_backfill_at': None,
    'last_backfill_data_time': None,
}


def _now_unix() -> float:
    """返回当前服务器 Unix 时间戳（独立封装以便单元测试精确注入时间）。"""
    return time.time()


def _iso_from_unix(ts: float) -> str:
    """将 Unix 时间戳格式化为带本地时区偏移的 ISO-8601 字符串，确保跨时区浏览器解析一致。"""
    return datetime.fromtimestamp(ts).astimezone().isoformat()


def _iso_from_datetime(value) -> str:
    """将数据库 datetime 格式化为带时区偏移的 ISO-8601 字符串。"""
    if value is None:
        return None
    return value.astimezone().isoformat()


def _record_ingest(server_now: float, reading_time_iso: str, is_backfill: bool) -> str:
    """记录最近一次网关上报与历史补传到达时间，供 /api/latest 区分离线与补传状态。"""
    received_at = _iso_from_unix(server_now)
    with _ingest_lock:
        _ingest_state['last_ingest_unix'] = server_now
        _ingest_state['last_ingest_at'] = received_at
        if is_backfill:
            _ingest_state['last_backfill_unix'] = server_now
            _ingest_state['last_backfill_at'] = received_at
            _ingest_state['last_backfill_data_time'] = reading_time_iso
    return received_at


def _get_ingest_status(server_now: float) -> dict:
    """读取当前网关最近上报与 15 秒内历史补传活跃状态。"""
    with _ingest_lock:
        last_ingest_at = _ingest_state['last_ingest_at']
        last_backfill_unix = _ingest_state['last_backfill_unix']
        last_backfill_data_time = _ingest_state['last_backfill_data_time']

    backfill_active = (
        last_backfill_unix is not None
        and (server_now - last_backfill_unix) <= BACKFILL_LAG_SECONDS
    )
    return {
        'received_at': last_ingest_at,
        'backfill_active': backfill_active,
        'backfill_data_time': last_backfill_data_time if backfill_active else None,
    }


def _faulted_sensor_labels(health_mask) -> list:
    if health_mask is None or health_mask == SENSOR_HEALTH_ALL:
        return []
    channel_bits = (
        (SENSOR_HEALTH_BH1750, '光照(BH1750)'),
        (SENSOR_HEALTH_SHT30, '温湿度(SHT30)'),
        (SENSOR_HEALTH_SH393, '土壤湿度(SH393)'),
        (SENSOR_HEALTH_JW01, 'CO2(JW01)'),
        (SENSOR_HEALTH_PH4052, '土壤pH(PH4052)'),
    )
    return [label for bit, label in channel_bits if (health_mask & bit) == 0]


def _fmt_metric(value, unit='') -> str:
    if value is None:
        return '—'
    return f'{value}{unit}'


def _reset_ingest_state() -> None:
    """重置内存中的上报状态（仅供单元测试隔离使用）。"""
    with _ingest_lock:
        for key in _ingest_state:
            _ingest_state[key] = None


# ==============================================================================
# 路由: POST /api/sensor_data
# 功能: 接收 EMQX Webhook 转发的传感器数据，入库并广播
# 来源: EMQX 配置的 Webhook 触发
# ==============================================================================
@api_bp.route('/sensor_data', methods=['POST'])
def handle_sensor_data():
    """
    处理传感器数据接收请求
    流程:
    1. 解析请求中的 JSON 数据
    2. 处理 EMQX 嵌套的 payload 结构（支持字符串和对象两种格式）
    3. 提取并校验传感器字段
    4. 将数据插入 PostgreSQL 数据库
    5. 通过 SSE 广播给所有在线客户端
    请求格式:
    {
        "temp": 25.3,          // 温度
        "air_humi": 65.2,      // 空气湿度
        "soil_humi": 45.8,     // 土壤湿度
        "light": 5200,         // 光照强度
        "ph": 6.5,             // pH值
        "co2": 580,            // CO2浓度
        "time": 1715000000     // Unix时间戳（必填）
    }
    或 EMQX 嵌套格式:
    {
        "payload": "{\"temp\":25.3,...}"  // JSON字符串格式
        或
        "payload": {"temp":25.3,...}      // JSON对象格式
    }
    返回:
        200: {"code": 0, "message": "success"}
        400: {"code": 400, "message": "..."}
        500: {"code": 500, "message": "..."}
    """
    try:
        # 获取请求体中的 JSON 数据
        data = request.get_json(silent=True)

        # 校验 JSON 数据是否存在且为对象
        if not isinstance(data, dict):
            log_warning("Received request without JSON object data")
            return jsonify({"code": 400, "message": "No JSON data"}), 400

        # 记录收到的原始数据（限制长度避免日志过大）
        raw_data_str = json.dumps(data, ensure_ascii=False)[:500]
        log_info(f"Received raw data: {raw_data_str}")

        # 处理 EMQX Webhook 的嵌套 payload 结构
        # EMQX 转发时可能将实际数据放在 payload 字段中
        payload = data
        if 'payload' in data:
            payload_str = data['payload']
            # 如果 payload 是字符串，需要解析为 JSON 对象
            if isinstance(payload_str, str):
                try:
                    payload = json.loads(payload_str)
                    log_info(f"Decoded payload from string: {json.dumps(payload, ensure_ascii=False)[:500]}")
                except json.JSONDecodeError as e:
                    log_error(f"Failed to decode payload JSON: {e}, raw payload string: {payload_str[:200]}")
                    return jsonify({"code": 400, "message": "Invalid payload JSON"}), 400
            else:
                # payload 已经是对象，直接使用
                payload = payload_str

        if not isinstance(payload, dict):
            log_warning("Received non-object sensor payload")
            return jsonify({"code": 400, "message": "Invalid payload format"}), 400

        # 从 payload 中提取各个传感器字段
        temp = payload.get('temp')           # 温度
        air_humi = payload.get('air_humi')   # 空气湿度
        soil_humi = payload.get('soil_humi') # 土壤湿度
        light = payload.get('light')         # 光照强度
        ph = payload.get('ph')               # pH值
        co2 = payload.get('co2')             # CO2浓度
        timestamp_unix = payload.get('time') # Unix时间戳（必填）
        raw_health = payload.get('health') if 'health' in payload else payload.get('health_mask')
        health_mask = parse_health_mask(raw_health)

        # 记录提取到的数据（便于追踪插入失败时的数据）
        extracted_data = {
            'temp': temp,
            'air_humi': air_humi,
            'soil_humi': soil_humi,
            'light': light,
            'ph': ph,
            'co2': co2,
            'time': timestamp_unix,
            'health_mask': health_mask,
        }
        log_info(f"Extracted fields: {extracted_data}")

        # 校验时间戳字段是否存在
        if not finite_number(timestamp_unix):
            log_warning("Missing 'time' field in payload, cannot insert")
            return jsonify({"code": 400, "message": "time 必须为有效 Unix 时间戳"}), 400

        try:
            reading_time = _iso_from_unix(timestamp_unix)
        except (ValueError, OverflowError, OSError):
            return jsonify(code=400, message='time 超出有效范围'), 400

        server_now = _now_unix()
        is_backfill = (server_now - float(timestamp_unix)) > BACKFILL_LAG_SECONDS

        # 按硬件健康掩码与传感器物理量程清洗异常通道，避免故障 0.0 或越界噪声污染入库/统计/趋势
        sanitized = mask_faulted_metrics(extracted_data, health_mask)
        temp_clean = sanitized['temp']
        air_humi_clean = sanitized['air_humi']
        soil_humi_clean = sanitized['soil_humi']
        light_clean = sanitized['light']
        ph_clean = sanitized['ph']
        co2_clean = sanitized['co2']

        # 连接数据库并插入数据
        conn = get_db()
        cur = conn.cursor()
        
        # SQL 插入语句：将 Unix 时间戳转换为 PostgreSQL 时间类型
        insert_sql = """
            INSERT INTO sensor_data (time, temp, air_humi, soil_humi, light, ph, co2, health_mask)
            VALUES (to_timestamp(%s), %s, %s, %s, %s, %s, %s, %s)
        """
        params = (timestamp_unix, temp_clean, air_humi_clean, soil_humi_clean, light_clean, ph_clean, co2_clean, health_mask)
        cur.execute(insert_sql, params)
        alert_reading = {
            **payload,
            'temp': temp_clean,
            'air_humi': air_humi_clean,
            'soil_humi': soil_humi_clean,
            'light': light_clean,
            'ph': ph_clean,
            'co2': co2_clean,
            'time': timestamp_unix,
        }
        # 历史缓存补传仅入库与推送前端，跳过实时告警与自动联动，防止陈旧读数误触发设备或告警风暴
        notifications = [] if is_backfill else process_reading(conn, alert_reading)
        faulted_labels = _faulted_sensor_labels(health_mask)
        sensor_summary = (
            f"温度 {_fmt_metric(temp_clean, '℃')} · "
            f"空湿 {_fmt_metric(air_humi_clean, '%')} · "
            f"土湿 {_fmt_metric(soil_humi_clean, '%')} · "
            f"光照 {_fmt_metric(light_clean, 'lux')} · "
            f"pH {_fmt_metric(ph_clean)} · "
            f"CO2 {_fmt_metric(co2_clean, 'ppm')}"
        )
        sensor_details = {
            'temp': temp_clean,
            'air_humi': air_humi_clean,
            'soil_humi': soil_humi_clean,
            'light': light_clean,
            'ph': ph_clean,
            'co2': co2_clean,
            'health_mask': health_mask,
            'is_backfill': is_backfill,
            'reading_time': reading_time,
        }
        if is_backfill:
            record_monitoring_log_safe(
                conn,
                'info',
                'sensor',
                f"收到网关历史缓存补传（采集于 {reading_time}）：{sensor_summary}",
                source='gateway-backfill',
                details=sensor_details,
            )
        elif faulted_labels:
            sensor_details['faulted_channels'] = faulted_labels
            record_monitoring_log_safe(
                conn,
                'warn',
                'sensor',
                f"检测到传感器通道异常（{'、'.join(faulted_labels)}）：{sensor_summary}",
                source='sensor-node',
                details=sensor_details,
            )
        else:
            record_monitoring_log_safe(
                conn,
                'debug',
                'sensor',
                f"传感器实时上报：{sensor_summary}",
                source='sensor-node',
                details=sensor_details,
            )
        for notice in notifications:
            notice_level = 'critical' if notice.get('level') == 'critical' else 'warn'
            metric_key = notice.get('metric', 'unknown')
            metric_name = RANGES.get(metric_key, {}).get('name', metric_key)
            record_monitoring_log_safe(
                conn,
                notice_level,
                'alert',
                f"环境告警触发：{metric_name}（{'严重' if notice_level == 'critical' else '一般'}）",
                source='alert-engine',
                details=notice,
            )
        conn.commit()
        
        cur.close()
        # 连接由 teardown_appcontext 自动归还连接池

        received_at = _record_ingest(server_now, reading_time, is_backfill)

        # 推送新数据到所有在线的 SSE 客户端（携带 is_backfill 便于前端区分离线补传与节点失联）
        push_data = {
            'time': reading_time,
            'temp': temp_clean,
            'air_humi': air_humi_clean,
            'soil_humi': soil_humi_clean,
            'light': light_clean,
            'ph': ph_clean,
            'co2': co2_clean,
            'health_mask': health_mask,
            'is_backfill': is_backfill,
            'received_at': received_at,
        }
        push_str = json.dumps(push_data, ensure_ascii=False)
        broadcast_sse(push_str)
        if notifications:
            broadcast_alerts(notifications)

        # 仅实时数据触发智能阈值联动（历史补传跳过，联动异常绝不影响数据上报）
        if not is_backfill:
            try:
                process_automation_for_reading(
                    conn,
                    {**alert_reading, 'health_mask': health_mask},
                )
            except Exception as auto_exc:
                log_warning(f"Automation evaluation skipped due to error: {auto_exc}")

        # 记录成功日志
        log_info(
            f"{'Backfill' if is_backfill else 'Live'} data inserted successfully: "
            f"temp={temp_clean}, air_humi={air_humi_clean}, time={timestamp_unix}"
        )
        return jsonify({"code": 0, "message": "success", "is_backfill": is_backfill}), 200

    except psycopg2.Error as e:
        # 数据库错误处理（约束违反、类型错误等）
        log_error(f"Database error while inserting: {e}")
        if 'params' in locals():
            log_error(f"SQL parameters that caused error: {params}")
        else:
            log_error("Could not capture SQL parameters due to earlier exception.")
        log_error(traceback.format_exc())
        return jsonify({"code": 500, "message": f"Database error: {str(e)}"}), 500

    except Exception as e:
        # 其他未知错误处理
        log_error(f"Unexpected error: {e}")
        log_error(traceback.format_exc())
        return jsonify({"code": 500, "message": str(e)}), 500


# ==============================================================================
# 路由: GET /api/stream
# 功能: SSE (Server-Sent Events) 实时数据流接口
# 用途: 前端仪表盘实时接收传感器数据更新
# ==============================================================================
@api_bp.route('/stream')
def stream():
    """
    SSE 实时数据流接口
    
    前端通过 EventSource 连接此接口，实现服务器主动推送
    当有新数据插入时，通过 broadcast_sse() 推送给所有客户端
    
    返回:
        text/event-stream 格式的 SSE 数据流
    """
    def event_stream():
        # 创建客户端消息队列（最大缓存10条）
        q = queue.Queue(maxsize=10)
        
        # 将客户端队列注册到 SSE 客户端列表
        add_sse_client(q)
        
        try:
            # Flush headers immediately; named events are observable by EventSource.
            yield "event: heartbeat\ndata: {}\n\n"
            # 持续等待新数据，每 25 秒发送心跳防止连接被代理/防火墙关闭
            while True:
                try:
                    # 阻塞等待数据，超时 25 秒则发送心跳
                    data = q.get(timeout=25)
                    if isinstance(data, tuple):
                        yield f"event: {data[0]}\ndata: {data[1]}\n\n"
                    else:
                        yield f"data: {data}\n\n"
                except queue.Empty:
                    # 心跳与传感器消息分开，不能作为读数送入图表。
                    yield "event: heartbeat\ndata: {}\n\n"
        finally:
            # 客户端断开连接时，移除队列
            remove_sse_client(q)

    # 返回 SSE 响应，声明内容类型为 text/event-stream
    return Response(event_stream(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ==============================================================================
# 路由: GET /api/latest
# 功能: 获取最新一条传感器数据
# 用途: 前端仪表盘卡片展示当前数值
# ==============================================================================
@api_bp.route('/latest')
def latest_data():
    """
    获取最新一条传感器数据
    查询 sensor_data 表中时间最晚的一条记录，用于前端仪表盘卡片展示
    返回:
        200: {time, temp, air_humi, soil_humi, light, ph, co2}
        404: {"error": "no data"}
        500: {"error": "..."}
    """
    try:
        # 连接数据库
        conn = get_db()
        cur = conn.cursor()
        
        # 查询最新一条数据（按时间倒序，取第一条）
        cur.execute("""
            SELECT time, temp, air_humi, soil_humi, light, ph, co2, health_mask
            FROM sensor_data
            ORDER BY time DESC
            LIMIT 1
        """)
        row = cur.fetchone()
        
        cur.close()

        # 处理无数据情况
        if not row:
            log_warning("No data found in sensor_data table")
            return jsonify({"error": "no data"}), 404

        # 构造返回数据，将时间转换为 ISO 格式，并按健康掩码与物理量程清洗历史/异常通道
        row_health = parse_health_mask(row[7] if len(row) > 7 else None)
        cleaned = mask_faulted_metrics(
            {
                'temp': row[1],
                'air_humi': row[2],
                'soil_humi': row[3],
                'light': row[4],
                'ph': row[5],
                'co2': row[6],
            },
            row_health,
        )
        ingest_status = _get_ingest_status(_now_unix())
        return jsonify({
            'time': _iso_from_datetime(row[0]),
            'temp': cleaned['temp'],
            'air_humi': cleaned['air_humi'],
            'soil_humi': cleaned['soil_humi'],
            'light': cleaned['light'],
            'ph': cleaned['ph'],
            'co2': cleaned['co2'],
            'health_mask': row_health,
            'received_at': ingest_status['received_at'],
            'backfill_active': ingest_status['backfill_active'],
            'backfill_data_time': ingest_status['backfill_data_time'],
        })
    except Exception as e:
        # 错误处理
        log_error(f"Error in /latest: {e}")
        log_error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500


# ==============================================================================
# 路由: GET /api/stats
# 功能: 获取最近24小时聚合统计数据
# 用途: 前端展示各指标的均值、最大值、最小值
# ==============================================================================
@api_bp.route('/stats')
def get_stats():
    """
    获取最近24小时聚合统计数据
    对每个传感器指标计算：平均值、最大值、最小值
    返回:
        {
            "temp": {"avg": 25.5, "max": 32.1, "min": 18.3},
            "air_humi": {"avg": 60.0, "max": 70.0, "min": 50.0},
            ...
        }
    """
    try:
        # 连接数据库
        conn = get_db()
        cur = conn.cursor()
        
        # SQL 查询：计算最近24小时各指标的统计值（自动剔除故障通道及超物理量程历史脏行）
        metrics = ('temp', 'air_humi', 'soil_humi', 'light', 'ph', 'co2')
        select_parts = []
        for metric in metrics:
            expr = healthy_metric_sql(metric)
            select_parts.append(f"AVG({expr}), MAX({expr}), MIN({expr})")
        sql = f"""
            SELECT {', '.join(select_parts)}
            FROM sensor_data
            WHERE time >= NOW() - INTERVAL '24 hours'
        """
        cur.execute(sql)
        row = cur.fetchone()
        
        cur.close()

        # 处理无数据情况（逐项判空，单路传感器持续故障时不影响其余指标统计）
        if not row:
            return jsonify({})

        stats = {}
        for idx, metric in enumerate(metrics):
            avg_val, max_val, min_val = row[idx * 3], row[idx * 3 + 1], row[idx * 3 + 2]
            if avg_val is not None and max_val is not None and min_val is not None:
                stats[metric] = {
                    'avg': round(float(avg_val), 1),
                    'max': round(float(max_val), 1),
                    'min': round(float(min_val), 1),
                }
        return jsonify(stats)
    except Exception as e:
        # 错误处理
        log_error(f"Error in /stats: {e}")
        return jsonify({'error': str(e)}), 500


# ==============================================================================
# 路由: GET /api/export
# 功能: 导出传感器数据为 CSV 文件
# 用途: 数据备份和离线分析
# ==============================================================================
@api_bp.route('/export')
def export_data():
    """
    导出传感器数据为 CSV 文件
    查询参数:
        start: 开始时间（可选，格式: YYYY-MM-DD HH:MM:SS）
        end: 结束时间（可选，格式: YYYY-MM-DD HH:MM:SS）
        params: 要导出的字段，逗号分隔（默认: temp）
                可选值: ph, co2, soil_humi, light, temp, air_humi
    返回:
        CSV 文件下载（Content-Disposition: attachment）
    """
    # 获取查询参数
    start_str = request.args.get('start')     # 开始时间
    end_str = request.args.get('end')         # 结束时间
    params_str = request.args.get('params', 'temp')  # 导出字段
    
    # 校验并过滤允许的字段（防止 SQL 注入）
    allowed_fields = ['ph', 'co2', 'soil_humi', 'light', 'temp', 'air_humi']
    fields = [f.strip() for f in params_str.split(',') if f.strip() in allowed_fields]
    
    # 如果没有合法字段，返回错误
    if not fields:
        return jsonify({'error': 'invalid params'}), 400
        
    try:
        # 连接数据库
        conn = get_db()
        cur = conn.cursor()
        
        # 动态构建 SQL 查询语句（剔除故障通道与超物理量程脏值，CSV 留空不输出伪造零值）
        select_fields = ', '.join(f"{healthy_metric_sql(f)} AS {f}" for f in fields)
        query = f"SELECT time, {select_fields} FROM sensor_data "
        sql_params = []
        conditions = []
        
        # 添加时间范围条件（如果提供）
        if start_str:
            conditions.append("time >= %s")
            sql_params.append(start_str)
        if end_str:
            conditions.append("time <= %s")
            sql_params.append(end_str)
            
        # 拼接 WHERE 子句
        if conditions:
            query += " WHERE " + " AND ".join(conditions)
            
        # 添加排序和限制（最多导出10000条）
        query += " ORDER BY time DESC LIMIT 10000"
        
        # 执行查询
        cur.execute(query, tuple(sql_params))
        rows = cur.fetchall()
        
        cur.close()

        # 使用 StringIO 构建 CSV 内容
        output = io.StringIO()
        writer = csv.writer(output)
        
        # 写入 CSV 表头
        writer.writerow(['Time'] + fields)
        
        # 写入数据行
        for row in rows:
            # 将时间格式化为可读字符串
            writer.writerow([row[0].strftime('%Y-%m-%d %H:%M:%S')] + list(row[1:]))
            
        # 返回 CSV 文件下载响应
        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={"Content-disposition": "attachment; filename=sensor_data.csv"}
        )
    except Exception as e:
        # 错误处理
        log_error(f"Error in /export: {e}")
        return jsonify({'error': str(e)}), 500


# ==============================================================================
# 路由: GET /api/trend
# 功能: 获取历史趋势数据（支持多种时间粒度）
# 用途: 前端图表展示数据随时间变化的趋势
# ==============================================================================
@api_bp.route('/trend')
def trend_data():
    """
    获取历史趋势数据
    查询参数:
        params: 要查询的字段，逗号分隔（默认: temp，最多2个）
        unit: 时间粒度（默认: hour），支持 30m/1h/6h/12h/hour/day/week/month/year/live
        start/end: 自定义时间范围（可选）
    """
    params_str = request.args.get('params', 'temp')
    unit = request.args.get('unit', 'hour')
    start_str = request.args.get('start')
    end_str = request.args.get('end')

    fields = parse_trend_fields(params_str)
    if not fields:
        return jsonify({'error': 'invalid params'}), 400

    if unit == 'live':
        try:
            return jsonify(query_live_trend(get_db(), fields))
        except Exception as e:
            log_error(f"Error in /trend live: {e}")
            return jsonify({'error': str(e)}), 500

    now = datetime.now()
    if start_str:
        try:
            start_date = parse_iso_datetime(start_str)
            end_date = parse_iso_datetime(end_str) if end_str else now
            if start_date.tzinfo is not None or end_date.tzinfo is not None:
                start_date, end_date = normalize_timezone_bounds(get_db(), start_date, end_date)
            if end_date < start_date:
                return jsonify(error='开始时间不能晚于结束时间'), 400
            if (end_date - start_date).days > 3660:
                return jsonify(error='自定义查询跨度不能超过 10 年'), 400
            db_interval, _ = resolve_custom_interval(start_date, end_date)
            limit = None
        except ValueError:
            return jsonify({'error': 'invalid date format'}), 400
        except Exception:
            log_error('Failed to normalize custom trend dates')
            return jsonify(error='趋势服务暂不可用'), 503
    else:
        preset = resolve_preset_window(unit, now)
        if preset is None:
            return jsonify({'error': 'invalid unit'}), 400
        start_date, end_date, db_interval, limit = preset

    try:
        payload = query_bucketed_trend(get_db(), fields, start_date, end_date, db_interval, limit=limit)
        return jsonify(payload)
    except Exception as e:
        log_error(f"Error in /trend: {e}")
        log_error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500


# ==============================================================================
# 路由: GET /api/ranges
# 功能: 获取传感器适宜阈值单一数据源定义
# ==============================================================================
@api_bp.route('/ranges', methods=['GET'])
def get_ranges():
    """返回传感器阈值配置字典，供前端动态判定指标状态与显示文案"""
    return jsonify({"code": 0, "data": RANGES}), 200
