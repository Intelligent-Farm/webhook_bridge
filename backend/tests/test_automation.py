"""Unit & route contract tests for smart threshold automation engine."""
from datetime import datetime, timedelta
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flask import Flask
from core.automation_engine import (
    evaluate_automation,
    evaluate_single_rule,
    resolve_effective_device_state,
    validate_rule_payload,
)
from core.automation_store import process_automation_for_reading
from core.sse import sse_clients
from routes.api import api_bp
from routes.automation import automation_bp
from routes.devices import devices_bp
from routes.middleware import register_middleware


def _make_rule(**overrides):
    base = {
        'id': 1,
        'rule_key': 'soil_pump',
        'name': '低湿自动灌溉',
        'metric': 'soil_humi',
        'device': 'pump',
        'direction': 'below',
        'trigger_threshold': 30.0,
        'release_threshold': 50.0,
        'enabled': True,
        'cooldown_seconds': 15,
        'last_triggered_at': None,
        'last_action_state': None,
    }
    base.update(overrides)
    return base


class AutomationEngineTests(unittest.TestCase):
    def test_below_hysteresis_boundaries_and_deadband(self):
        rule = _make_rule(direction='below', trigger_threshold=30.0, release_threshold=50.0)
        now = datetime(2026, 12, 26, 12, 0, 0)

        # Below trigger -> ON
        actions = evaluate_automation('auto', [rule], {'soil_humi': 29.9}, {}, now)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['device'], 'pump')
        self.assertEqual(actions[0]['state'], 1)
        self.assertIn('29.9%', actions[0]['reason'])

        # Exact boundary 30.0 & middle 40.0 & upper boundary 50.0 -> deadband HOLD (no command)
        on_state = {'pump': {'ack_state': 1, 'ack_ok': True, 'ack_at': now - timedelta(seconds=30)}}
        for val in (30.0, 40.0, 50.0):
            with self.subTest(soil_humi=val):
                self.assertEqual(evaluate_automation('auto', [rule], {'soil_humi': val}, on_state, now), [])

        # Above release -> OFF when currently ON
        off_actions = evaluate_automation('auto', [rule], {'soil_humi': 50.1}, on_state, now)
        self.assertEqual(len(off_actions), 1)
        self.assertEqual(off_actions[0]['state'], 0)

    def test_above_hysteresis_boundaries_and_deadband(self):
        rule = _make_rule(
            id=2,
            name='高温自动通风',
            metric='temp',
            device='fan',
            direction='above',
            trigger_threshold=32.0,
            release_threshold=28.0,
        )
        now = datetime(2026, 12, 26, 12, 0, 0)

        # Above trigger -> ON
        actions = evaluate_automation('auto', [rule], {'temp': 32.5}, {}, now)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['device'], 'fan')
        self.assertEqual(actions[0]['state'], 1)

        # Inside deadband [28, 32] -> HOLD
        on_state = {'fan': {'last_cmd_state': 1, 'last_cmd_at': now - timedelta(seconds=20)}}
        for val in (28.0, 30.0, 32.0):
            with self.subTest(temp=val):
                self.assertEqual(evaluate_automation('auto', [rule], {'temp': val}, on_state, now), [])

        # Below release -> OFF
        off_actions = evaluate_automation('auto', [rule], {'temp': 27.9}, on_state, now)
        self.assertEqual(len(off_actions), 1)
        self.assertEqual(off_actions[0]['state'], 0)

    def test_manual_mode_never_emits_actions(self):
        rule = _make_rule()
        now = datetime(2026, 12, 26, 12, 0, 0)
        self.assertEqual(evaluate_automation('manual', [rule], {'soil_humi': 10.0}, {}, now), [])

    def test_does_not_repeat_command_when_already_in_target_state_or_in_flight(self):
        rule = _make_rule()
        now = datetime(2026, 12, 26, 12, 0, 0)
        # In-flight command (last_cmd_at newer than ack_at)
        in_flight = {
            'pump': {
                'last_cmd_state': 1,
                'last_cmd_at': now - timedelta(seconds=2),
                'ack_state': 0,
                'ack_ok': True,
                'ack_at': now - timedelta(seconds=60),
            }
        }
        self.assertEqual(resolve_effective_device_state(in_flight['pump'], now=now), 1)
        self.assertEqual(evaluate_automation('auto', [rule], {'soil_humi': 20.0}, in_flight, now), [])

    def test_lost_command_unacked_times_out_and_auto_retries_after_cooldown(self):
        rule = _make_rule(
            id=2, name='高温自动通风', metric='temp', device='fan',
            direction='above', trigger_threshold=32.0, release_threshold=28.0,
            cooldown_seconds=15,
            last_triggered_at=datetime(2026, 12, 26, 13, 31, 29, 979000),
        )
        lost_cmd_state = {
            'fan': {
                'last_cmd_state': 1,
                'last_cmd_at': datetime(2026, 12, 26, 13, 31, 29, 979000),
                'ack_state': 0,
                'ack_ok': True,
                'ack_at': datetime(2026, 12, 26, 13, 29, 13, 629000),
            }
        }
        # Within 8s in-flight window -> still treated as ON (1), suppressed
        t_in_flight = datetime(2026, 12, 26, 13, 31, 34)
        self.assertEqual(resolve_effective_device_state(lost_cmd_state['fan'], now=t_in_flight), 1)
        self.assertEqual(evaluate_automation('auto', [rule], {'temp': 32.2}, lost_cmd_state, t_in_flight), [])

        # After 8s timeout (and 15s cooldown) with still no ACK -> falls back to confirmed ack_state=0 and retries ON
        t_retry = datetime(2026, 12, 26, 13, 31, 46)
        self.assertEqual(resolve_effective_device_state(lost_cmd_state['fan'], now=t_retry), 0)
        actions = evaluate_automation('auto', [rule], {'temp': 32.2}, lost_cmd_state, t_retry)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['device'], 'fan')
        self.assertEqual(actions[0]['state'], 1)

        # Device with no historical ACK at all (ack_at=None, e.g. unimplemented pump) keeps last_cmd_state to avoid spam
        never_acked = {
            'pump': {
                'last_cmd_state': 1,
                'last_cmd_at': datetime(2026, 12, 26, 13, 26, 57),
                'ack_state': None,
                'ack_ok': None,
                'ack_at': None,
            }
        }
        pump_rule = _make_rule(last_triggered_at=datetime(2026, 12, 26, 13, 26, 57))
        self.assertEqual(resolve_effective_device_state(never_acked['pump'], now=t_retry), 1)
        self.assertEqual(evaluate_automation('auto', [pump_rule], {'soil_humi': 0.0}, never_acked, t_retry), [])

    def test_does_not_spam_off_when_initial_device_state_is_unknown(self):
        rule = _make_rule()
        now = datetime(2026, 12, 26, 12, 0, 0)
        # Normal reading (> 50%) when pump state is unknown -> no spurious OFF
        self.assertEqual(evaluate_automation('auto', [rule], {'soil_humi': 65.0}, {}, now), [])

    def test_cooldown_prevents_rapid_chatter_and_allows_after_expiry(self):
        now = datetime(2026, 12, 26, 12, 0, 10)
        rule = _make_rule(cooldown_seconds=15, last_triggered_at=datetime(2026, 12, 26, 12, 0, 0))
        on_state = {'pump': {'ack_state': 1, 'ack_ok': True, 'ack_at': datetime(2026, 12, 26, 12, 0, 1)}}

        # 10s < 15s cooldown -> suppressed
        self.assertEqual(evaluate_automation('auto', [rule], {'soil_humi': 60.0}, on_state, now), [])

        # 15s >= 15s cooldown -> allowed
        later = datetime(2026, 12, 26, 12, 0, 15)
        actions = evaluate_automation('auto', [rule], {'soil_humi': 60.0}, on_state, later)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['state'], 0)

    def test_multi_rule_same_device_uses_safe_or_priority(self):
        now = datetime(2026, 12, 26, 12, 0, 0)
        temp_rule = _make_rule(
            id=2, name='高温通风', metric='temp', device='fan',
            direction='above', trigger_threshold=32.0, release_threshold=28.0,
        )
        co2_rule = _make_rule(
            id=4, name='高碳通风', metric='co2', device='fan',
            direction='above', trigger_threshold=1000.0, release_threshold=700.0,
        )
        on_state = {'fan': {'ack_state': 1, 'ack_ok': True, 'ack_at': now - timedelta(seconds=30)}}

        # One wants ON, one wants OFF -> stay ON (no command)
        self.assertEqual(
            evaluate_automation('auto', [temp_rule, co2_rule], {'temp': 34.0, 'co2': 500}, on_state, now),
            [],
        )
        # One in deadband (30C), one wants OFF (500 ppm) -> HOLD ON (don't prematurely shut off)
        self.assertEqual(
            evaluate_automation('auto', [temp_rule, co2_rule], {'temp': 30.0, 'co2': 500}, on_state, now),
            [],
        )
        # Both below release -> turn OFF
        actions = evaluate_automation('auto', [temp_rule, co2_rule], {'temp': 26.0, 'co2': 500}, on_state, now)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['state'], 0)
        self.assertEqual(actions[0]['rule_ids'], [2, 4])

    def test_multi_rule_on_cooldown_does_not_block_unrelated_ready_rule(self):
        now = datetime(2026, 12, 26, 12, 0, 20)
        temp_rule = _make_rule(
            id=2, name='高温通风', metric='temp', device='fan',
            direction='above', trigger_threshold=32.0, release_threshold=28.0,
            cooldown_seconds=60, last_triggered_at=datetime(2026, 12, 26, 12, 0, 0),
        )
        co2_rule = _make_rule(
            id=4, name='高碳通风', metric='co2', device='fan',
            direction='above', trigger_threshold=1000.0, release_threshold=700.0,
            cooldown_seconds=15, last_triggered_at=None,
        )
        off_state = {'fan': {'ack_state': 0, 'ack_ok': True, 'ack_at': datetime(2026, 12, 26, 12, 0, 1)}}

        # Both temp and co2 exceed trigger; temp_rule is in cooldown but co2_rule is ready -> MUST turn ON
        actions = evaluate_automation('auto', [temp_rule, co2_rule], {'temp': 35.0, 'co2': 1200}, off_state, now)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['device'], 'fan')
        self.assertEqual(actions[0]['state'], 1)
        self.assertEqual(actions[0]['rule_ids'], [4])

    def test_subsecond_cooldown_and_same_second_ack_failure_handling(self):
        # Sub-second cooldown precision: 14.2s < 15s must remain suppressed
        rule = _make_rule(
            cooldown_seconds=15,
            last_triggered_at=datetime(2026, 12, 26, 12, 0, 0, 900000),
        )
        on_state = {'pump': {'ack_state': 1, 'ack_ok': True, 'ack_at': datetime(2026, 12, 26, 12, 0, 1)}}
        self.assertEqual(
            evaluate_automation('auto', [rule], {'soil_humi': 60.0}, on_state, datetime(2026, 12, 26, 12, 0, 15, 100000)),
            [],
        )

        # Same-second command followed by failed ACK -> effective state must be None (not 1)
        failed_ack_row = {
            'last_cmd_state': 1,
            'last_cmd_at': datetime(2026, 12, 26, 12, 0, 5, 100000),
            'ack_state': 1,
            'ack_ok': False,
            'ack_at': datetime(2026, 12, 26, 12, 0, 5, 450000),
        }
        self.assertIsNone(resolve_effective_device_state(failed_ack_row))
        # After cooldown expires, engine retries ON rather than assuming pump succeeded
        retry_rule = _make_rule(cooldown_seconds=15, last_triggered_at=datetime(2026, 12, 26, 12, 0, 5, 100000))
        actions = evaluate_automation(
            'auto', [retry_rule], {'soil_humi': 20.0}, {'pump': failed_ack_row},
            datetime(2026, 12, 26, 12, 0, 21),
        )
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['state'], 1)
        # And when reading recovers, it does not spam a spurious OFF for a failed ON
        self.assertEqual(
            evaluate_automation(
                'auto', [retry_rule], {'soil_humi': 60.0}, {'pump': failed_ack_row},
                datetime(2026, 12, 26, 12, 0, 21),
            ),
            [],
        )

    def test_joined_multi_rule_actor_name_is_capped_at_64_chars(self):
        now = datetime(2026, 12, 26, 12, 0, 0)
        r1 = _make_rule(id=1, name='A' * 45, metric='temp', device='fan', direction='above', trigger_threshold=30.0, release_threshold=26.0)
        r2 = _make_rule(id=2, name='B' * 45, metric='co2', device='fan', direction='above', trigger_threshold=900.0, release_threshold=600.0)
        actions = evaluate_automation('auto', [r1, r2], {'temp': 35.0, 'co2': 1200.0}, {}, now)
        self.assertEqual(len(actions), 1)
        self.assertLessEqual(len(actions[0]['rule_name']), 64)

    def test_skips_missing_or_non_finite_metrics(self):
        rule = _make_rule()
        for bad in (None, True, float('nan'), float('inf'), '25'):
            desired, reason, valid = evaluate_single_rule(rule, {'soil_humi': bad})
            self.assertIsNone(desired)
            self.assertIsNone(reason)
            self.assertFalse(valid)

    def test_faulted_sensor_channel_is_skipped_by_automation_engine(self):
        now = datetime(2026, 12, 26, 16, 0, 0)
        soil_rule = _make_rule(id=1, metric='soil_humi', device='pump', direction='below', trigger_threshold=30.0, release_threshold=50.0)
        light_rule = _make_rule(id=3, name='弱光补光', metric='light', device='light', direction='below', trigger_threshold=200.0, release_threshold=500.0)
        temp_rule = _make_rule(id=2, name='高温通风', metric='temp', device='fan', direction='above', trigger_threshold=32.0, release_threshold=28.0)

        # health_mask = 0x1A (bit1 SHT30 + bit3 JW01 + bit4 PH4052 healthy; bit0 BH1750 & bit2 SH393 faulted)
        reading = {'soil_humi': 0.0, 'light': 0.0, 'temp': 34.0, 'health_mask': 0x1A}
        actions = evaluate_automation('auto', [soil_rule, light_rule, temp_rule], reading, {}, now)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['device'], 'fan')
        self.assertEqual(actions[0]['state'], 1)

        # When health_mask marks all healthy (0x1F), soil & light DO trigger as expected
        healthy_reading = {'soil_humi': 0.0, 'light': 0.0, 'temp': 25.0, 'health_mask': 0x1F}
        actions_all = evaluate_automation('auto', [soil_rule, light_rule, temp_rule], healthy_reading, {}, now)
        self.assertEqual({a['device'] for a in actions_all}, {'pump', 'light'})

    def test_rule_validation_enforces_hysteresis_and_bounds(self):
        # Valid below rule
        ok = validate_rule_payload({
            'name': '低湿灌溉', 'metric': 'soil_humi', 'device': 'pump',
            'direction': 'below', 'trigger_threshold': 30, 'release_threshold': 50,
            'enabled': True, 'cooldown_seconds': 15,
        })
        self.assertEqual(ok['trigger_threshold'], 30.0)
        self.assertEqual(ok['release_threshold'], 50.0)

        invalid_cases = [
            # Below rule without hysteresis (trigger >= release)
            {'name': 'bad', 'metric': 'soil_humi', 'device': 'pump', 'direction': 'below', 'trigger_threshold': 50, 'release_threshold': 50},
            {'name': 'bad', 'metric': 'soil_humi', 'device': 'pump', 'direction': 'below', 'trigger_threshold': 60, 'release_threshold': 50},
            # Above rule without hysteresis (trigger <= release)
            {'name': 'bad', 'metric': 'temp', 'device': 'fan', 'direction': 'above', 'trigger_threshold': 28, 'release_threshold': 32},
            # Bool threshold
            {'name': 'bad', 'metric': 'temp', 'device': 'fan', 'direction': 'above', 'trigger_threshold': True, 'release_threshold': 0},
            # Invalid metric / device / direction / cooldown
            {'name': 'bad', 'metric': 'wind', 'device': 'fan', 'direction': 'above', 'trigger_threshold': 32, 'release_threshold': 28},
            {'name': 'bad', 'metric': 'temp', 'device': 'heater', 'direction': 'above', 'trigger_threshold': 32, 'release_threshold': 28},
            {'name': 'bad', 'metric': 'temp', 'device': 'fan', 'direction': 'equal', 'trigger_threshold': 32, 'release_threshold': 28},
            {'name': 'bad', 'metric': 'temp', 'device': 'fan', 'direction': 'above', 'trigger_threshold': 32, 'release_threshold': 28, 'cooldown_seconds': -1},
            {'name': '   ', 'metric': 'temp', 'device': 'fan', 'direction': 'above', 'trigger_threshold': 32, 'release_threshold': 28},
        ]
        for payload in invalid_cases:
            with self.subTest(payload=payload):
                with self.assertRaises(ValueError):
                    validate_rule_payload(payload)


class AutomationStoreAndRouteTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(TESTING=True, SECRET_KEY='test-only')
        self.app.register_blueprint(api_bp, url_prefix='/api')
        self.app.register_blueprint(devices_bp, url_prefix='/api')
        self.app.register_blueprint(automation_bp, url_prefix='/api/automation')
        register_middleware(self.app)
        self.client = self.app.test_client()

    def login(self):
        with self.client.session_transaction() as sess:
            sess['user_id'] = 1
            sess['username'] = 'dean3002'

    def test_automation_endpoints_require_login(self):
        self.assertEqual(self.client.get('/api/automation').status_code, 401)
        self.assertEqual(self.client.put('/api/automation/mode', json={'mode': 'auto'}).status_code, 401)
        self.assertEqual(self.client.put('/api/automation/rules', json={'rules': []}).status_code, 401)
        self.assertEqual(self.client.post('/api/automation/rules', json={}).status_code, 401)
        self.assertEqual(self.client.delete('/api/automation/rules/1').status_code, 401)

    def test_process_automation_dispatches_mqtt_persists_auto_source_and_broadcasts_sse(self):
        conn = MagicMock()
        config = {
            'mode': 'auto',
            'updated_at': '2026-12-26T12:00:00',
            'updated_by': 'dean3002',
            'rules': [_make_rule(id=1), _make_rule(id=3, name='弱光补光', metric='light', device='light', trigger_threshold=200.0, release_threshold=500.0)],
        }
        with patch('core.automation_store.fetch_automation_config', return_value=config), \
             patch('core.automation_store.fetch_device_states', return_value={}), \
             patch('core.automation_store.publish_device_command') as publish, \
             patch('core.automation_store.save_device_command') as save_cmd, \
             patch('core.automation_store.mark_rules_triggered') as mark_trig, \
             patch('core.automation_store.broadcast_device_command') as broadcast:
            dispatched = process_automation_for_reading(
                conn,
                {'soil_humi': 24.5, 'light': 150.0, 'temp': 25.0},
                now=datetime(2026, 12, 26, 12, 5, 0),
            )

        self.assertEqual(len(dispatched), 2)
        self.assertEqual(publish.call_count, 2)
        publish.assert_any_call('pump', 1)
        publish.assert_any_call('light', 1)
        self.assertEqual(save_cmd.call_count, 2)
        for call in save_cmd.call_args_list:
            self.assertEqual(call.kwargs['source'], 'auto')
            self.assertTrue(call.kwargs['reason'])
        self.assertEqual(mark_trig.call_count, 2)
        self.assertEqual(broadcast.call_count, 2)
        self.assertEqual(dispatched[0]['source'], 'auto')
        self.assertEqual(dispatched[0]['source_label'], '自动联动')

    def test_mode_switch_validates_and_broadcasts_named_sse_event(self):
        self.login()
        stream_resp = self.client.get('/api/stream', buffered=False)
        next(stream_resp.response)

        bad = self.client.put('/api/automation/mode', json={'mode': 'turbo'})
        self.assertEqual(bad.status_code, 400)

        updated = {'mode': 'auto', 'updated_at': '2026-12-26T12:00:00', 'updated_by': 'dean3002', 'rules': []}
        with patch('routes.automation.get_db'), \
             patch('routes.automation.update_automation_mode', return_value=updated) as upd:
            resp = self.client.put('/api/automation/mode', json={'mode': 'auto'})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json['data']['mode'], 'auto')
        upd.assert_called_once()

        chunk = next(stream_resp.response).decode()
        self.assertTrue(chunk.startswith('event: automation_update\ndata: '))
        self.assertIn('"mode": "auto"', chunk)
        stream_resp.close()
        self.assertEqual(sse_clients, [])

    def test_put_rules_rejects_invalid_hysteresis_with_400(self):
        self.login()
        bad_rules = [{
            'id': 1, 'name': '低湿灌溉', 'metric': 'soil_humi', 'device': 'pump',
            'direction': 'below', 'trigger_threshold': 55.0, 'release_threshold': 40.0,
            'enabled': True, 'cooldown_seconds': 15,
        }]
        with patch('routes.automation.get_db'):
            resp = self.client.put('/api/automation/rules', json={'rules': bad_rules})
        self.assertEqual(resp.status_code, 400)
        self.assertIn('回差', resp.json['message'])

    def test_history_endpoint_validates_and_passes_source_filter(self):
        self.login()
        bad = self.client.get('/api/devices/history?source=unknown')
        self.assertEqual(bad.status_code, 400)

        sample = [{
            'id': 10, 'created_at': '2026-12-26T12:05:00', 'device': 'pump',
            'event_type': 'command', 'state': 1, 'ok': None,
            'actor': '低湿自动灌溉', 'source': 'auto', 'source_label': '自动联动',
            'reason': '土壤湿度 25% < 30%，自动开启灌溉水泵',
        }]
        with patch('routes.devices.get_db'), \
             patch('routes.devices.fetch_device_control_logs', return_value=sample) as fetch_logs:
            resp = self.client.get('/api/devices/history?source=auto&limit=20')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json['data'], sample)
        self.assertEqual(fetch_logs.call_args.kwargs['source'], 'auto')

    def test_manual_control_is_rejected_with_409_in_auto_mode(self):
        self.login()
        with patch('routes.devices.get_db'), \
             patch('routes.devices.fetch_automation_mode', return_value='auto'), \
             patch('routes.devices.publish_device_command') as publish:
            resp = self.client.post('/api/devices/control', json={'device': 'fan', 'state': 1})
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json['code'], 409)
        self.assertIn('自动联动模式', resp.json['message'])
        publish.assert_not_called()

    def test_process_automation_uses_row_lock_and_releases_on_noop(self):
        conn = MagicMock()
        with patch('core.automation_store.fetch_automation_config', return_value={'mode': 'manual', 'rules': []}) as fetch_cfg:
            result = process_automation_for_reading(conn, {'temp': 40.0})
        self.assertEqual(result, [])
        fetch_cfg.assert_called_once_with(conn, for_update=True, preserve_datetime=True)
        conn.rollback.assert_called_once()
        conn.commit.assert_not_called()

    def test_sensor_ingestion_runs_automation_and_isolates_automation_errors(self):
        with patch('routes.api.get_db') as db, \
             patch('routes.api.process_reading', return_value=[]), \
             patch('routes.api.broadcast_sse') as sse, \
             patch('routes.api.broadcast_alerts'), \
             patch('routes.api.process_automation_for_reading', side_effect=RuntimeError('auto boom')) as auto_fn:
            resp = self.client.post('/api/sensor_data', json={'time': int(time.time()), 'soil_humi': 22.0, 'temp': 25.0})
        self.assertEqual(resp.status_code, 200)
        db.return_value.commit.assert_called_once()
        sse.assert_called_once()
        auto_fn.assert_called_once()

    def test_failed_off_ack_retries_off_instead_of_staying_stuck_on(self):
        now = datetime(2026, 12, 26, 12, 5, 0)
        rule = _make_rule(trigger_threshold=35.0, release_threshold=55.0)
        states = {
            'pump': {
                'last_command_state': 0,
                'last_command_at': now - timedelta(seconds=30),
                'ack_state': 0,
                'ack_ok': False,
                'ack_at': now - timedelta(seconds=25),
            }
        }
        actions = evaluate_automation('auto', [rule], {'soil_humi': 60.0}, states, now)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]['device'], 'pump')
        self.assertEqual(actions[0]['state'], 0)

    def test_encode_edge_rules_payload_and_retained_mqtt_sync(self):
        from core.device_control import encode_edge_rules_payload, publish_edge_rules

        rules = [
            _make_rule(id=1, metric='temp', device='fan', direction='above',
                       trigger_threshold=28.5, release_threshold=25.0, cooldown_seconds=15, enabled=True),
            _make_rule(id=2, metric='soil_humi', device='pump', direction='below',
                       trigger_threshold=35.0, release_threshold=55.0, cooldown_seconds=20, enabled=False),
            _make_rule(id=3, metric='light', device='light', direction='below',
                       trigger_threshold=300.0, release_threshold=800.0, cooldown_seconds=10, enabled=True),
        ]
        payload = encode_edge_rules_payload('auto', rules)
        self.assertEqual(payload, '{"m":1,"r":[[0,1,1,285,250,15],[3,3,0,3000,8000,10]]}')
        self.assertLessEqual(len(payload.encode('utf-8')), 255)

        with patch('core.device_control.mqtt_publish.single') as pub_single:
            out = publish_edge_rules('auto', rules)
        self.assertEqual(out, payload)
        pub_single.assert_called_once()
        self.assertEqual(pub_single.call_args.args[0], 'farm/control/rules')
        self.assertEqual(pub_single.call_args.args[1], payload)
        self.assertTrue(pub_single.call_args.kwargs['retain'])
        self.assertEqual(pub_single.call_args.kwargs['qos'], 1)

        self.login()
        mode_payload = {'mode': 'auto', 'updated_at': '2026-12-29T00:00:00', 'updated_by': 'admin', 'rules': rules}
        with patch('routes.automation.get_db'), \
             patch('routes.automation.update_automation_mode', return_value=mode_payload), \
             patch('routes.automation.broadcast_automation_update'), \
             patch('routes.automation.publish_edge_rules', return_value=payload) as sync_pub:
            resp = self.client.put('/api/automation/mode', json={'mode': 'auto'})
        self.assertEqual(resp.status_code, 200)
        sync_pub.assert_called_once_with('auto', rules)


if __name__ == '__main__':
    unittest.main()
