"""Migration contracts. No real database or external AI calls."""
import queue
import sys
import time
import unittest
from pathlib import Path
from datetime import datetime
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flask import Flask
from routes.auth import auth_bp
from routes.api import api_bp
from routes.devices import devices_bp
from routes.ai import ai_bp
from routes.views import views_bp, FRONTEND_DIST
from routes.middleware import register_middleware
from core.device_control import clear_device_acks
from core.sse import sse_clients, broadcast_alerts


class FrontendContracts(unittest.TestCase):
    def setUp(self):
        clear_device_acks()
        self.app = Flask(__name__, template_folder=FRONTEND_DIST)
        self.app.config.update(TESTING=True, SECRET_KEY='test-only')
        self.app.register_blueprint(auth_bp, url_prefix='/auth')
        self.app.register_blueprint(api_bp, url_prefix='/api')
        self.app.register_blueprint(devices_bp, url_prefix='/api')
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
        for path in ['/api/latest', '/api/stats', '/api/trend', '/api/stream', '/api/devices/control', '/api/devices/status', '/api/devices/history']:
            self.assertEqual(self.client.get(path).status_code, 401)

    def test_devices_status_restores_persisted_acks_after_restart(self):
        self.login()
        persisted = {'fan': {'device': 'fan', 'state': 1, 'ok': True, 'received_at': '2026-12-26T00:10:00'}}
        with patch('routes.devices.get_db') as get_db, patch('routes.devices.fetch_device_acks', return_value=persisted):
            resp = self.client.get('/api/devices/status')
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.json['data']['fan']['state'], 1)
            self.assertTrue(resp.json['data']['fan']['ok'])
            get_db.assert_called_once()

    def test_devices_history_validates_params_and_returns_logs(self):
        self.login()
        bad_dev = self.client.get('/api/devices/history?device=heater')
        self.assertEqual(bad_dev.status_code, 400)
        bad_lim = self.client.get('/api/devices/history?limit=999')
        self.assertEqual(bad_lim.status_code, 400)

        sample = [{'id': 1, 'created_at': '2026-12-26T00:10:00', 'device': 'fan', 'event_type': 'ack', 'state': 1, 'ok': True, 'actor': 'hardware'}]
        with patch('routes.devices.get_db'), patch('routes.devices.fetch_device_control_logs', return_value=sample) as fetch_logs:
            resp = self.client.get('/api/devices/history?device=fan&limit=10')
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.json['data'], sample)
            fetch_logs.assert_called_once()

    def test_control_ack_persists_to_db_before_broadcasting(self):
        order = []
        anon_client = self.app.test_client()
        with patch('routes.devices.get_db') as db, \
             patch('routes.devices.save_device_ack', side_effect=lambda *_: order.append('save')), \
             patch('routes.devices.broadcast_device_ack', side_effect=lambda *_: order.append('broadcast')):
            db.return_value.commit.side_effect = lambda: order.append('commit')
            resp = anon_client.post('/api/control_ack', json={'ack': 1, 'device': 'fan', 'state': 1, 'ok': 1})
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(order, ['save', 'commit', 'broadcast'])

    def test_control_ack_accepts_emqx_webhook_and_broadcasts_named_event(self):
        self.login()
        stream_resp = self.client.get('/api/stream', buffered=False)
        next(stream_resp.response)

        # EMQX Webhook POST arrives without a browser session cookie
        anon_client = self.app.test_client()
        emqx_envelope = {
            'topic': 'farm/control/ack',
            'payload': '{"ack":1,"device":"fan","state":1,"ok":1}',
        }
        with patch('routes.devices.get_db'), patch('routes.devices.save_device_ack'):
            ack_resp = anon_client.post('/api/control_ack', json=emqx_envelope)
        self.assertEqual(ack_resp.status_code, 200)
        self.assertEqual(ack_resp.json['data']['device'], 'fan')
        self.assertEqual(ack_resp.json['data']['state'], 1)
        self.assertTrue(ack_resp.json['data']['ok'])

        chunk = next(stream_resp.response).decode()
        self.assertTrue(chunk.startswith('event: device_ack\ndata: '))
        self.assertIn('"device": "fan"', chunk)
        stream_resp.close()
        self.assertEqual(sse_clients, [])

        with patch('routes.devices.get_db'), patch('routes.devices.fetch_device_acks', return_value={}):
            status_resp = self.client.get('/api/devices/status')
        self.assertEqual(status_resp.status_code, 200)
        self.assertEqual(status_resp.json['data']['fan']['state'], 1)
        self.assertTrue(status_resp.json['data']['fan']['ok'])

    def test_control_ack_rejects_invalid_payloads(self):
        anon_client = self.app.test_client()
        invalid_payloads = [
            {'ack': 0, 'device': 'fan', 'state': 1, 'ok': 1},
            {'ack': 1, 'device': 'heater', 'state': 1, 'ok': 1},
            {'ack': 1, 'device': 'fan', 'state': True, 'ok': 1},
            {'ack': 1, 'device': 'fan', 'state': 1, 'ok': 2},
            {'device': 'fan', 'state': 1},
            {'payload': '{"ack":1,"device":"fan","state":1}'},
            {'payload': 'not-json'},
        ]
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                resp = anon_client.post('/api/control_ack', json=payload)
                self.assertEqual(resp.status_code, 400)

    def test_device_control_publishes_one_strict_hardware_command(self):
        self.login()
        with patch('routes.devices.publish_device_command') as publish, \
             patch('routes.devices.get_db'), \
             patch('routes.devices.fetch_automation_mode', return_value='manual'), \
             patch('routes.devices.save_device_command'):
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
        with patch('routes.devices.publish_device_command') as publish:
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
        with patch('routes.devices.get_db'), \
             patch('routes.devices.fetch_automation_mode', return_value='manual'), \
             patch('routes.devices.publish_device_command', side_effect=OSError('broker unavailable')):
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

    def test_alert_trend_link_converts_utc_to_database_timestamp_zone(self):
        self.login()
        with patch('routes.api.get_db') as get_db:
            cur = get_db.return_value.cursor.return_value
            cur.fetchone.return_value = (datetime(2026, 9, 22, 12, 0), datetime(2026, 9, 22, 12, 2))
            cur.fetchall.return_value = [(datetime(2026, 9, 22, 12, 0), 30)]
            response = self.client.get('/api/trend', query_string=dict(unit='custom', params='temp', start='2026-09-22T04:00:00Z', end='2026-09-22T04:02:00Z'))
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json['datasets']['temp'], [30.0, None, None])
            self.assertEqual(response.json['full_labels'][0], '2026-09-22 12:00')

    def test_alert_invalidation_is_a_named_event_not_sensor_data(self):
        self.login()
        response = self.client.get('/api/stream', buffered=False)
        next(response.response)
        broadcast_alerts([dict(id=1, metric='temp', level='warning', version=1)])
        chunk = next(response.response).decode()
        self.assertTrue(chunk.startswith('event: alerts\ndata: '))
        self.assertIn('"notifications"', chunk)
        response.close()
        self.assertEqual(sse_clients, [])

    def test_ingestion_commits_alert_state_before_broadcasting(self):
        reading = dict(time=int(time.time()), temp=30)
        order = []
        with patch('routes.api.get_db') as db, patch('routes.api.process_reading') as process, patch('routes.api.broadcast_sse') as sensor, patch('routes.api.broadcast_alerts') as alerts:
            process.side_effect = lambda *_: order.append('evaluate') or [{'id': 1}]
            db.return_value.commit.side_effect = lambda: order.append('commit')
            sensor.side_effect = lambda *_: order.append('sensor')
            alerts.side_effect = lambda *_: order.append('alerts')
            result = self.client.post('/api/sensor_data', json=reading)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(order, ['evaluate', 'commit', 'sensor', 'alerts'])

    def test_ingestion_does_not_commit_or_broadcast_on_alert_storage_failure(self):
        with patch('routes.api.get_db') as db, patch('routes.api.process_reading', side_effect=RuntimeError('test failure')), patch('routes.api.broadcast_sse') as sensor, patch('routes.api.broadcast_alerts') as alerts, patch('routes.api.log_error'):
            result = self.client.post('/api/sensor_data', json=dict(time=int(time.time()), temp=30))
            self.assertEqual(result.status_code, 500)
            db.return_value.commit.assert_not_called()
            sensor.assert_not_called()
            alerts.assert_not_called()


if __name__ == '__main__':
    unittest.main()
