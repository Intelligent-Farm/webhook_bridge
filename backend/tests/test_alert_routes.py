"""HTTP contract and security tests; database boundary is isolated."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flask import Flask
from routes.alerts import alerts_bp
from routes.middleware import register_middleware
from core.alert_store import Conflict, validate_rules, validate_filters
from core.ranges import RANGES


def rules():
    return [dict(metric=m, enabled=True, trigger_seconds=60, recovery_seconds=30, version=1) for m in RANGES]


class AlertRouteTests(unittest.TestCase):
    def setUp(self):
        app = Flask(__name__)
        app.config.update(TESTING=True, SECRET_KEY='test-only')
        app.register_blueprint(alerts_bp, url_prefix='/api/alerts')
        register_middleware(app)
        self.client = app.test_client()

    def login(self):
        with self.client.session_transaction() as s:
            s.update(user_id=1, username='测试用户', alert_csrf='test-token')

    def test_every_endpoint_requires_login(self):
        for method, url in [('get', '/api/alerts'), ('get', '/api/alerts/summary'),
                            ('get', '/api/alerts/1'), ('get', '/api/alerts/rules'),
                            ('put', '/api/alerts/rules'), ('post', '/api/alerts/1/ack')]:
            with self.subTest(url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 401)

    def test_shared_summary_supplies_csrf_token(self):
        self.login()
        with patch('routes.alerts.store.summary', return_value={'unconfirmed': 3, 'active_metrics': ['temp']}):
            r = self.client.get('/api/alerts/summary')
        self.assertEqual(r.json['data']['unconfirmed'], 3)
        self.assertEqual(r.json['data']['csrf_token'], 'test-token')

    def test_mutations_reject_missing_csrf_before_touching_database(self):
        self.login()
        with patch('routes.alerts.store.acknowledge') as ack:
            self.assertEqual(self.client.post('/api/alerts/1/ack', json={'version': 1}).status_code, 403)
            ack.assert_not_called()

    def test_acknowledgement_passes_actor_and_optional_note(self):
        self.login()
        with patch('routes.alerts.store.acknowledge', return_value={'id': 1, 'status': 'active'}) as ack, patch('routes.alerts.broadcast_alerts'):
            r = self.client.post('/api/alerts/1/ack', json={'version': 1, 'note': ' 已检查 '}, headers={'X-Alert-CSRF': 'test-token'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json['data']['status'], 'active')
        ack.assert_called_once_with(1, 1, '已检查', 1, '测试用户')

    def test_stale_ack_version_returns_conflict(self):
        self.login()
        with patch('routes.alerts.store.acknowledge', side_effect=Conflict('告警已升级，请刷新后确认')):
            r = self.client.post('/api/alerts/1/ack', json={'version': 1}, headers={'X-Alert-CSRF': 'test-token'})
        self.assertEqual(r.status_code, 409)

    def test_invalid_payloads_do_not_mutate(self):
        self.login()
        with patch('routes.alerts.store.acknowledge') as ack:
            for data in ([], None, {'version': True}, {'version': 0}, {'version': 1, 'note': 1}, {'version': 1, 'note': 'x' * 1001}):
                r = self.client.post('/api/alerts/1/ack', json=data, headers={'X-Alert-CSRF': 'test-token'})
                self.assertIn(r.status_code, (400, 415))
            ack.assert_not_called()

    def test_rule_changes_require_all_six_metrics_and_valid_integer_seconds(self):
        for invalid in ([], rules()[:-1], rules() + [rules()[0]]):
            with self.assertRaises(ValueError):
                validate_rules(invalid)
        for key, value in [('enabled', 1), ('trigger_seconds', True), ('trigger_seconds', 0), ('recovery_seconds', 86401), ('version', -1)]:
            data = rules()
            data[0][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                validate_rules(data)
        self.assertEqual(len(validate_rules(rules())), 6)

    def test_filters_validate_and_parse_utc_dates(self):
        result = validate_filters({'status': 'active', 'metric': 'temp', 'level': 'critical', 'unconfirmed': 'true', 'page': '2', 'start': '2026-09-22T00:00:00+08:00', 'end': '2026-09-23T00:00:00+08:00'})
        self.assertEqual(result['page'], 2)
        self.assertIsNotNone(result['start'].tzinfo)
        for args in ({'page': '0'}, {'metric': 'sql'}, {'status': 'bad'}, {'level': 'bad'}, {'page_size': '200'}, {'unconfirmed': 'perhaps'}, {'start': 'no-date'}, {'start': '2026-09-23', 'end': '2026-09-22'}):
            with self.subTest(args=args), self.assertRaises(ValueError):
                validate_filters(args)

    def test_database_failure_does_not_leak_connection_details(self):
        self.login()
        with patch('routes.alerts.store.summary', side_effect=RuntimeError('secret-database-host')):
            r = self.client.get('/api/alerts/summary')
        self.assertEqual(r.status_code, 503)
        self.assertNotIn('secret-database-host', r.get_data(as_text=True))


if __name__ == '__main__':
    unittest.main()
