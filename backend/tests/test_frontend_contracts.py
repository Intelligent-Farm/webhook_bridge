"""Migration contracts. No real database or external AI calls."""
import queue
import sys
import unittest
from pathlib import Path
from datetime import datetime
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flask import Flask
from routes.auth import auth_bp
from routes.api import api_bp
from routes.ai import ai_bp
from routes.views import views_bp, FRONTEND_DIST
from routes.middleware import register_middleware
from core.sse import sse_clients


class FrontendContracts(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__, template_folder=FRONTEND_DIST)
        self.app.config.update(TESTING=True, SECRET_KEY='test-only')
        self.app.register_blueprint(auth_bp, url_prefix='/auth')
        self.app.register_blueprint(api_bp, url_prefix='/api')
        self.app.register_blueprint(ai_bp, url_prefix='/api/ai')
        self.app.register_blueprint(views_bp)
        register_middleware(self.app)
        self.client = self.app.test_client()

    def login(self):
        with self.client.session_transaction() as session:
            session['user_id'] = 7
            session['username'] = 'review-user'

    def test_legacy_urls_redirect_to_spa_without_templates(self):
        for path, target in [('/auth/login_page', '/login'), ('/auth/register_page', '/register')]:
            response = self.client.get(path)
            self.assertEqual(response.status_code, 302)
            self.assertTrue(response.location.endswith(target))
        self.login()
        response = self.client.get('/auth/login_page')
        self.assertTrue(response.location.endswith('/dashboard'))

    def test_stream_has_observable_heartbeat_and_removes_client_on_close(self):
        self.login()
        with patch('routes.api.queue.Queue') as factory:
            factory.return_value.get.side_effect = queue.Empty
            response = self.client.get('/api/stream', buffered=False)
            first = next(iter(response.response)).decode()
            self.assertIn('event: heartbeat\n', first)
            self.assertIn('data: {}\n\n', first)
            self.assertEqual(response.headers.get('X-Accel-Buffering'), 'no')
            response.close()
            self.assertNotIn(factory.return_value, sse_clients)

    def test_private_sensor_data_remains_protected(self):
        for path in ['/api/latest', '/api/stats', '/api/trend', '/api/stream', '/api/devices/control']:
            self.assertEqual(self.client.get(path).status_code, 401)

    def test_device_control_publishes_one_strict_hardware_command(self):
        self.login()
        with patch('routes.api.publish_device_command') as publish:
            response = self.client.post('/api/devices/control', json={'device': 'fan', 'state': 1})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json['data'], {'device': 'fan', 'state': 1})
            publish.assert_called_once_with('fan', 1)

    def test_device_control_rejects_invalid_or_ambiguous_payloads(self):
        self.login()
        invalid_payloads = [
            {'device': 'heater', 'state': 1},
            {'device': 'fan', 'state': True},
            {'device': 'fan', 'state': '1'},
            {'device': 'fan', 'state': 1, 'extra': 0},
            {'device': 'fan'},
        ]
        with patch('routes.api.publish_device_command') as publish:
            for payload in invalid_payloads:
                with self.subTest(payload=payload):
                    response = self.client.post('/api/devices/control', json=payload)
                    self.assertEqual(response.status_code, 400)
            duplicate = self.client.post(
                '/api/devices/control',
                data='{"device":"fan","device":"pump","state":1}',
                content_type='application/json',
            )
            self.assertEqual(duplicate.status_code, 400)
            publish.assert_not_called()

    def test_device_control_reports_mqtt_publish_failure(self):
        self.login()
        with patch('routes.api.publish_device_command', side_effect=OSError('broker unavailable')):
            response = self.client.post('/api/devices/control', json={'device': 'pump', 'state': 0})
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json['code'], 503)


    def test_ai_places_history_before_the_current_sensor_question(self):
        self.login()
        reading = dict(time='2026-09-19T12:00:00', temp=24, air_humi=65, soil_humi=50, light=5000, ph=6.5, co2=600)
        with patch('routes.ai.get_latest_sensor_data', return_value=reading), patch('routes.ai.call_ai_api', return_value=('reply', None)) as call:
            response = self.client.post('/api/ai/ask', json=dict(question='CURRENT_QUESTION', history=[dict(role='user', content='PREVIOUS_QUESTION'), dict(role='assistant', content='PREVIOUS_ANSWER')]))
            self.assertEqual(response.status_code, 200)
            messages = call.call_args.args[0]
            self.assertEqual([item['role'] for item in messages], ['system', 'user', 'assistant', 'user'])
            self.assertEqual(messages[1]['content'], 'PREVIOUS_QUESTION')
            self.assertIn('CURRENT_QUESTION', messages[-1]['content'])

    def test_missing_trend_buckets_do_not_become_zero_readings(self):
        self.login()
        with patch('routes.api.get_db') as get_db:
            get_db.return_value.cursor.return_value.fetchall.return_value = [(datetime(2026, 9, 19, 12, 0), 0)]
            response = self.client.get('/api/trend?unit=custom&params=temp&start=2026-09-19T12:00&end=2026-09-19T12:02')
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json['datasets']['temp'], [0.0, None, None])


if __name__ == '__main__':
    unittest.main()
