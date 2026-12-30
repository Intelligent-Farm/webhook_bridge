"""Unit tests for monitoring log validation, filtering, pagination, export, and client logging."""
from datetime import datetime, timezone
import os
import sys
import unittest
from unittest.mock import MagicMock, patch

from flask import Flask

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from core.log_store import (
    list_monitoring_logs,
    record_monitoring_log_safe,
    validate_log_filters,
)
from routes.logs import logs_bp
from routes.middleware import register_middleware


class MonitoringLogsTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(TESTING=True, SECRET_KEY='test-only')
        self.app.register_blueprint(logs_bp, url_prefix='/api/logs')
        register_middleware(self.app)
        self.client = self.app.test_client()

    def login(self):
        with self.client.session_transaction() as sess:
            sess['user_id'] = 1
            sess['username'] = 'tester'

    def test_validate_filters_accepts_date_range_levels_and_rejects_invalid(self):
        parsed = validate_log_filters({
            'level': 'error,critical',
            'category': 'device',
            'exclude_debug': 'true',
            'q': 'fan',
            'start': '2026-12-30T00:00:00Z',
            'end': '2026-12-30T12:00:00Z',
            'page': '2',
            'page_size': '50',
        })
        self.assertEqual(parsed['levels'], ['error', 'critical'])
        self.assertEqual(parsed['category'], 'device')
        self.assertTrue(parsed['exclude_debug'])
        self.assertEqual(parsed['q'], 'fan')
        self.assertEqual(parsed['page'], 2)
        self.assertEqual(parsed['page_size'], 50)
        self.assertIsNotNone(parsed['start'].tzinfo)
        self.assertIsNotNone(parsed['end'].tzinfo)

        with self.assertRaises(ValueError):
            validate_log_filters({'level': 'unknown'})
        with self.assertRaises(ValueError):
            validate_log_filters({'category': 'invalid_cat'})
        with self.assertRaises(ValueError):
            validate_log_filters({
                'start': '2026-12-30T12:00:00Z',
                'end': '2026-12-30T08:00:00Z',
            })
        with self.assertRaises(ValueError):
            validate_log_filters({'page_size': '500'})

    def test_list_logs_returns_paginated_items_and_level_counts(self):
        class _FakeCursor:
            def __init__(self):
                self.calls = []
                self.step = 0

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def execute(self, sql, params=None):
                self.calls.append((sql, params))
                self.step += 1

            def fetchall(self):
                if self.step == 1:
                    return [
                        {'level': 'critical', 'cnt': 1},
                        {'level': 'error', 'cnt': 2},
                        {'level': 'warn', 'cnt': 3},
                        {'level': 'info', 'cnt': 4},
                        {'level': 'debug', 'cnt': 10},
                    ]
                return [{
                    'id': 42,
                    'created_at': datetime(2026, 12, 30, 8, 0, 0, tzinfo=timezone.utc),
                    'level': 'error',
                    'category': 'device',
                    'source': 'actuator',
                    'actor': 'hardware',
                    'message': '硬件执行回执失败',
                    'details': {'device': 'fan', 'ok': False},
                }]

            def fetchone(self):
                return {'total': 2}

        class _FakeConn:
            def __init__(self):
                self.cur = _FakeCursor()

            def cursor(self, cursor_factory=None):
                return self.cur

        conn = _FakeConn()
        filters = validate_log_filters({'level': 'error', 'page': '1', 'page_size': '20'})
        result = list_monitoring_logs(conn, filters)

        self.assertEqual(result['total'], 2)
        self.assertEqual(result['counts']['all'], 20)
        self.assertEqual(result['counts']['critical'], 1)
        self.assertEqual(result['counts']['error'], 2)
        self.assertEqual(result['counts']['debug'], 10)
        self.assertEqual(len(result['items']), 1)
        self.assertEqual(result['items'][0]['level_label'], '错误')
        self.assertEqual(result['items'][0]['category_label'], '设备控制')
        self.assertIsNotNone(datetime.fromisoformat(result['items'][0]['created_at']).tzinfo)

    def test_logs_routes_require_auth_and_support_export_and_client_logging(self):
        unauth = self.client.get('/api/logs')
        self.assertEqual(unauth.status_code, 401)

        self.login()
        bad_range = self.client.get('/api/logs?start=2026-12-30T10:00:00Z&end=2026-12-30T09:00:00Z')
        self.assertEqual(bad_range.status_code, 400)

        sample_rows = [{
            'id': 7,
            'created_at': '2026-12-30T10:00:00+08:00',
            'level': 'warn',
            'level_label': '警告',
            'category': 'sensor',
            'category_label': '传感采集',
            'source': 'sensor-node',
            'actor': None,
            'message': '传感器通道异常',
            'details': {'health_mask': 29},
        }]
        with patch('routes.logs.get_db'), \
             patch('routes.logs.export_monitoring_logs', return_value=sample_rows):
            csv_resp = self.client.get('/api/logs/export?format=csv&level=warn')
            self.assertEqual(csv_resp.status_code, 200)
            self.assertIn('text/csv', csv_resp.content_type)
            self.assertIn('传感器通道异常', csv_resp.get_data(as_text=True))

            txt_resp = self.client.get('/api/logs/export?format=txt&level=warn')
            self.assertEqual(txt_resp.status_code, 200)
            self.assertIn('[WARN]', txt_resp.get_data(as_text=True))

        with patch('routes.logs.get_db') as mock_db, \
             patch('routes.logs.insert_monitoring_log', return_value=99) as mock_ins:
            resp = self.client.post('/api/logs/client', json={
                'level': 'warn',
                'category': 'system',
                'message': '采集节点离线超 15 秒',
                'details': {'age_sec': 18},
            })
            self.assertEqual(resp.status_code, 201)
            self.assertEqual(resp.json['data']['id'], 99)
            mock_ins.assert_called_once()
            mock_db.return_value.commit.assert_called_once()

    def test_record_monitoring_log_safe_ignores_mock_connections(self):
        mock_conn = MagicMock()
        self.assertIsNone(record_monitoring_log_safe(mock_conn, 'info', 'system', 'hello'))
        mock_conn.cursor.assert_not_called()


if __name__ == '__main__':
    unittest.main()
