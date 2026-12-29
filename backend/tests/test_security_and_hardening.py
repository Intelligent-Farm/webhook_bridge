"""
回归测试：验证码空串绕过防护、用户名修改兼容、畸形 JSON 容错与 CORS 预检放行
"""
import os
import sys
import unittest
from unittest.mock import MagicMock, patch

from flask import Flask

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from routes.api import api_bp
from routes.auth import auth_bp
from routes.middleware import register_middleware


class SecurityAndHardeningTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(TESTING=True, SECRET_KEY='test-only')
        self.app.register_blueprint(api_bp, url_prefix='/api')
        self.app.register_blueprint(auth_bp, url_prefix='/auth')
        register_middleware(self.app)
        self.client = self.app.test_client()

    def test_login_and_register_reject_empty_captcha_without_session(self):
        resp = self.client.post('/auth/login', json={'username': 'alice', 'password': 'secret', 'captcha': ''})
        self.assertEqual(resp.status_code, 400)
        self.assertIn('验证码', resp.json['message'])

        resp_reg = self.client.post('/auth/register', json={'username': 'alice', 'password': 'secret123', 'captcha': ''})
        self.assertEqual(resp_reg.status_code, 400)
        self.assertIn('验证码', resp_reg.json['message'])

    def test_login_consumes_captcha_on_first_failed_guess(self):
        with self.client.session_transaction() as sess:
            sess['captcha'] = 'abcd'

        first = self.client.post('/auth/login', json={'username': 'alice', 'password': 'secret', 'captcha': 'wrong'})
        self.assertEqual(first.status_code, 400)

        # Even sending the originally correct code must fail because the first failed attempt consumed it
        second = self.client.post('/auth/login', json={'username': 'alice', 'password': 'secret', 'captcha': 'abcd'})
        self.assertEqual(second.status_code, 400)
        self.assertIn('验证码', second.json['message'])

    def test_profile_update_accepts_new_username_and_rejects_bad_types(self):
        with self.client.session_transaction() as sess:
            sess['user_id'] = 7
            sess['username'] = 'oldname'

        conn = MagicMock()
        cur = MagicMock()
        cur.fetchone.return_value = None
        conn.cursor.return_value = cur

        with patch('routes.auth.get_db', return_value=conn):
            resp = self.client.put('/auth/profile', json={'new_username': 'newname'})
            self.assertEqual(resp.status_code, 200)
            conn.commit.assert_called_once()

            bad = self.client.put('/auth/profile', json={'new_username': 12345})
            self.assertEqual(bad.status_code, 400)

    def test_sensor_data_rejects_malformed_or_non_dict_payload_with_400(self):
        resp1 = self.client.post('/api/sensor_data', data='not-json', content_type='application/json')
        self.assertEqual(resp1.status_code, 400)

        resp2 = self.client.post('/api/sensor_data', json={'payload': None})
        self.assertEqual(resp2.status_code, 400)

        resp3 = self.client.post('/api/sensor_data', json={'payload': '[1, 2, 3]'})
        self.assertEqual(resp3.status_code, 400)

    def test_cors_options_preflight_not_blocked_with_401(self):
        resp = self.client.options('/api/latest')
        self.assertNotEqual(resp.status_code, 401)

    def test_sensor_api_timestamps_are_timezone_aware_iso8601(self):
        from datetime import datetime
        import json

        with self.client.session_transaction() as sess:
            sess['user_id'] = 1
            sess['username'] = 'tester'

        ts = 1798300000
        payload = {
            'temp': 24.5,
            'air_humi': 55.0,
            'soil_humi': 45.0,
            'light': 300.0,
            'ph': 6.8,
            'co2': 420,
            'time': ts,
            'health': 31,
        }
        with patch('routes.api._now_unix', return_value=float(ts + 1)), \
             patch('routes.api.get_db') as db, \
             patch('routes.api.process_reading', return_value=[]), \
             patch('routes.api.broadcast_sse') as sse, \
             patch('routes.api.broadcast_alerts'), \
             patch('routes.api.process_automation_for_reading'):
            resp = self.client.post('/api/sensor_data', json=payload)
            self.assertEqual(resp.status_code, 200)
            pushed = json.loads(sse.call_args.args[0])
            self.assertIsNotNone(datetime.fromisoformat(pushed['time']).tzinfo)
            self.assertIsNotNone(datetime.fromisoformat(pushed['received_at']).tzinfo)

            db.return_value.cursor.return_value.fetchone.return_value = (
                datetime.fromtimestamp(ts), 24.5, 55.0, 45.0, 300.0, 6.8, 420, 31
            )
            latest = self.client.get('/api/latest')
            self.assertEqual(latest.status_code, 200)
            self.assertIsNotNone(datetime.fromisoformat(latest.json['time']).tzinfo)
            self.assertIsNotNone(datetime.fromisoformat(latest.json['received_at']).tzinfo)


if __name__ == '__main__':
    unittest.main()
