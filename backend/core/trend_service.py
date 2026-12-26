"""
历史趋势查询与时间桶聚合服务模块

职责:
    - 传感器趋势字段校验与时间范围/时间桶粒度解析
    - TimescaleDB time_bucket / date_trunc 聚合查询与实时 60 条查询
    - 缺失时间桶对齐与 None 补齐（区分缺失读数与真实零值）
"""
from datetime import datetime, timedelta
from core.sensor_health import healthy_metric_sql

ALLOWED_TREND_FIELDS = ('ph', 'co2', 'soil_humi', 'light', 'temp', 'air_humi')

_INTERVAL_STEPS = {
    '5 seconds': timedelta(seconds=5),
    '10 seconds': timedelta(seconds=10),
    '1 minute': timedelta(minutes=1),
    '10 minutes': timedelta(minutes=10),
    '1 hour': timedelta(hours=1),
    '1 day': timedelta(days=1),
    '1 week': timedelta(weeks=1),
}


def parse_trend_fields(params_str: str) -> list[str]:
    """解析逗号分隔的传感器字段，过滤非法项并限制最多返回 2 个字段。"""
    return [f.strip() for f in params_str.split(',') if f.strip() in ALLOWED_TREND_FIELDS][:2]


def parse_iso_datetime(value: str) -> datetime:
    """解析 ISO 时间字符串（兼容结尾 Z 的 UTC 写法）。"""
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def resolve_preset_window(unit: str, now: datetime) -> tuple[datetime, datetime, str, int] | None:
    """根据预设时间粒度返回 (start_date, end_date, db_interval, limit)。"""
    intervals = {
        '30m': (now - timedelta(minutes=30), '5 seconds', 360),
        '1h': (now - timedelta(hours=1), '10 seconds', 360),
        '6h': (now - timedelta(hours=6), '1 minute', 360),
        '12h': (now - timedelta(hours=12), '1 minute', 720),
        'hour': (now - timedelta(hours=24), '1 minute', 1440),
        'day': (now - timedelta(days=7), '10 minutes', 1008),
        'week': (now - timedelta(weeks=8), '1 week', 8),
        'month': (now - timedelta(days=365), '1 month', 12),
        'year': (now - timedelta(days=1825), '1 year', 5),
    }
    if unit not in intervals:
        return None
    start_date, db_interval, limit = intervals[unit]
    return start_date, now, db_interval, limit


def resolve_custom_interval(start_date: datetime, end_date: datetime) -> tuple[str, int]:
    """根据自定义起止时间跨度自动推导时间桶粒度与最大点数。"""
    delta = end_date - start_date
    if delta.days > 60:
        return '1 day', 1000
    if delta.days > 2:
        return '1 hour', 1000
    return '1 minute', 1000


def align_timestamp(dt: datetime, interval_str: str) -> datetime:
    """将时间戳向下对齐到对应时间桶边界。"""
    if interval_str == '5 seconds':
        return dt.replace(second=(dt.second // 5) * 5, microsecond=0)
    if interval_str == '10 seconds':
        return dt.replace(second=(dt.second // 10) * 10, microsecond=0)
    if interval_str == '1 minute':
        return dt.replace(second=0, microsecond=0)
    if interval_str == '10 minutes':
        return dt.replace(minute=(dt.minute // 10) * 10, second=0, microsecond=0)
    if interval_str == '1 hour':
        return dt.replace(minute=0, second=0, microsecond=0)
    if interval_str == '1 day':
        return dt.replace(hour=0, minute=0, second=0, microsecond=0)
    if interval_str == '1 week':
        monday = dt - timedelta(days=dt.weekday())
        return monday.replace(hour=0, minute=0, second=0, microsecond=0)
    return dt


def _make_naive(dt: datetime | None) -> datetime | None:
    return dt.replace(tzinfo=None) if dt else None


def build_bucket_series(
    rows,
    fields: list[str],
    start_date: datetime,
    end_date: datetime,
    db_interval: str,
    limit: int | None = None,
) -> dict:
    """将数据库聚合行补齐为连续时间桶序列，缺失桶保留 None（绝不补零）。"""
    data_map = {}
    for row in rows:
        if row[0]:
            data_map[_make_naive(row[0])] = row[1:]

    step = _INTERVAL_STEPS.get(db_interval)
    padded_rows = []
    if step is not None:
        current_time = align_timestamp(start_date, db_interval)
        aligned_end = align_timestamp(end_date, db_interval)
        while current_time <= aligned_end:
            val = data_map.get(current_time)
            if val is not None:
                padded_rows.append((current_time, *val))
            else:
                padded_rows.append((current_time, *[None for _ in fields]))
            current_time += step
    else:
        padded_rows = [(_make_naive(r[0]), *r[1:]) for r in rows if r[0]]

    time_fmt = '%Y-%m-%d %H:%M:%S' if db_interval in ('5 seconds', '10 seconds') else '%Y-%m-%d %H:%M'
    labels = [b[0].strftime(time_fmt) for b in padded_rows]
    full_labels = list(labels)
    datasets = {f: [] for f in fields}

    for row in padded_rows:
        for idx, field in enumerate(fields):
            val = row[idx + 1]
            datasets[field].append(round(float(val), 2) if val is not None else None)

    if limit is not None:
        labels = labels[-limit:]
        full_labels = full_labels[-limit:]
        for field in fields:
            datasets[field] = datasets[field][-limit:]

    return {'labels': labels, 'full_labels': full_labels, 'datasets': datasets}


def normalize_timezone_bounds(conn, start_date: datetime, end_date: datetime) -> tuple[datetime, datetime]:
    """将带时区的起止时间按数据库会话时区转换为无时区 TIMESTAMP，与 to_timestamp() 入库保持一致。"""
    cur = conn.cursor()
    try:
        cur.execute(
            'SELECT %s::timestamptz::timestamp, %s::timestamptz::timestamp',
            (start_date, end_date),
        )
        return cur.fetchone()
    finally:
        cur.close()


def query_live_trend(conn, fields: list[str]) -> dict:
    """查询最近 60 条原始传感器数据（实时模式，过滤故障通道与超物理量程脏值）。"""
    cur = conn.cursor()
    try:
        select_fields = ', '.join(f"{healthy_metric_sql(f)} AS {f}" for f in fields)
        sql = f"SELECT time, {select_fields} FROM sensor_data ORDER BY time DESC LIMIT 60"
        cur.execute(sql)
        rows = cur.fetchall()
    finally:
        cur.close()

    rows.reverse()
    labels = []
    full_labels = []
    datasets = {f: [] for f in fields}

    for row in rows:
        time_str = row[0].strftime('%Y-%m-%d %H:%M:%S')
        labels.append(time_str)
        full_labels.append(time_str)
        for idx, field in enumerate(fields):
            val = row[idx + 1]
            datasets[field].append(round(float(val), 2) if val is not None else None)

    return {'labels': labels, 'full_labels': full_labels, 'datasets': datasets}


def query_bucketed_trend(
    conn,
    fields: list[str],
    start_date: datetime,
    end_date: datetime,
    db_interval: str,
    limit: int | None = None,
) -> dict:
    """按时间桶执行 AVG 聚合查询并补齐缺失桶。"""
    if db_interval == '1 month':
        bucket_expr = "date_trunc('month', time)"
    elif db_interval == '1 year':
        bucket_expr = "date_trunc('year', time)"
    else:
        bucket_expr = f"time_bucket(CAST('{db_interval}' AS INTERVAL), time)"

    avg_selects = ', '.join([f'AVG({healthy_metric_sql(f)}) AS avg_{f}' for f in fields])
    sql = f"""
        SELECT
            {bucket_expr} AS bucket,
            {avg_selects}
        FROM sensor_data
        WHERE time >= %s AND time <= %s
        GROUP BY bucket
        ORDER BY bucket ASC
    """
    cur = conn.cursor()
    try:
        cur.execute(sql, (start_date, end_date))
        rows = cur.fetchall()
    finally:
        cur.close()

    return build_bucket_series(rows, fields, start_date, end_date, db_interval, limit=limit)
