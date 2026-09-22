"""Initialize the additive alert schema: python backend/init_alerts.py."""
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
    print('告警表与六项默认规则已就绪；已有记录和设置保持不变。')
