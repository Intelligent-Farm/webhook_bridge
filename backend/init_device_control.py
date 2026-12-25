"""Initialize additive device control state & history tables: python backend/init_device_control.py."""
from pathlib import Path
import psycopg2
from config import DB_CONFIG


def initialize(conn):
    with conn.cursor() as cur:
        cur.execute(Path(__file__).with_suffix('.sql').read_text(encoding='utf-8'))


if __name__ == '__main__':
    with psycopg2.connect(**DB_CONFIG, connect_timeout=5) as connection:
        initialize(connection)
    connection.close()
    print('设备控制状态表与审计日志表已就绪；已有记录保持不变。')
