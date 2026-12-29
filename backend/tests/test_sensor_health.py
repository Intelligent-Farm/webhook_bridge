"""Unit tests for sensor health masking, physical bounds, and null-safe /api/stats."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from datetime import datetime
from flask import Flask
from core.sensor_health import (
    SENSOR_HEALTH_ALL,
    SENSOR_HEALTH_BH1750,
    SENSOR_HEALTH_SHT30,
    healthy_metric_sql,
    is_within_physical_bounds,
    mask_faulted_metrics,
)
from core.trend_service import query_bucketed_trend, query_live_trend
from routes.ai import get_latest_sensor_data
from routes.api import api_bp, _reset_ingest_state
from routes.middleware import register_middleware


class SensorHealthAndApiTests(unittest.TestCase):
    def setUp(self):
        _reset_ingest_state()
        self.app = Flask(__name__)
        self.app.config.update(TESTING=True, SECRET_KEY='test-only')
        self.app.register_blueprint(api_bp, url_prefix='/api')
        register_middleware(self.app)
        self.client = self.app.test_client()

    def login(self):
        with self.client.session_transaction() as session:
            session['user_id'] = 1
            session['username'] = 'tester'

    def test_physical_bounds_match_sensor_datasheets(self):
        self.assertTrue(is_within_physical_bounds('temp', -40.0))
        self.assertTrue(is_within_physical_bounds('temp', 125.0))
        self.assertFalse(is_within_physical_bounds('temp', -45.0))
        self.assertFalse(is_within_physical_bounds('temp', 130.0))

        self.assertTrue(is_within_physical_bounds('air_humi', 0.0))
        self.assertTrue(is_within_physical_bounds('air_humi', 100.0))
        self.assertFalse(is_within_physical_bounds('air_humi', -0.1))
        self.assertFalse(is_within_physical_bounds('air_humi', 101.0))

        self.assertTrue(is_within_physical_bounds('soil_humi', 0.0))
        self.assertTrue(is_within_physical_bounds('soil_humi', 100.0))
        self.assertFalse(is_within_physical_bounds('soil_humi', 105.0))

        self.assertTrue(is_within_physical_bounds('light', 0.0))
        self.assertTrue(is_within_physical_bounds('light', 54612.5))
        self.assertFalse(is_within_physical_bounds('light', -1.0))
        self.assertFalse(is_within_physical_bounds('light', 70000.0))

        self.assertTrue(is_within_physical_bounds('ph', 0.0))
        self.assertTrue(is_within_physical_bounds('ph', 14.0))
        self.assertFalse(is_within_physical_bounds('ph', -0.5))
        self.assertFalse(is_within_physical_bounds('ph', 14.5))

        self.assertFalse(is_within_physical_bounds('co2', 0))
        self.assertTrue(is_within_physical_bounds('co2', 250))
        self.assertTrue(is_within_physical_bounds('co2', 350))
        self.assertTrue(is_within_physical_bounds('co2', 2000))
        self.assertFalse(is_within_physical_bounds('co2', 2500))

        self.assertFalse(is_within_physical_bounds('temp', float('nan')))
        self.assertFalse(is_within_physical_bounds('temp', float('inf')))
        self.assertFalse(is_within_physical_bounds('temp', True))

    def test_mask_faulted_metrics_masks_faulted_and_out_of_bounds_values(self):
        reading = {
            'temp': 22.5,
            'air_humi': 50.0,
            'soil_humi': 0.0,
            'light': 0.0,
            'ph': 18.0,   # out of 0..14 datasheet range
            'co2': 400,
        }
        # BH1750 faulted (bit0=0), all other bits healthy
        mask = SENSOR_HEALTH_ALL & ~SENSOR_HEALTH_BH1750
        cleaned = mask_faulted_metrics(reading, mask)
        self.assertEqual(cleaned['temp'], 22.5)
        self.assertEqual(cleaned['soil_humi'], 0.0)
        self.assertIsNone(cleaned['light'])
        self.assertIsNone(cleaned['ph'])
        self.assertEqual(cleaned['co2'], 400)

    def test_ingestion_nulls_faulted_channels_before_db_insert_and_sse(self):
        # SHT30 faulted (bit1=0) reports 0.0 temp/air_humi -> must be stored & pushed as None
        mask = SENSOR_HEALTH_ALL & ~SENSOR_HEALTH_SHT30
        payload = {
            'temp': 0.0,
            'air_humi': 0.0,
            'soil_humi': 45.0,
            'light': 320.5,
            'ph': 6.8,
            'co2': 420,
            'time': 1780000000,
            'health': mask,
        }
        with patch('routes.api.get_db') as db, \
             patch('routes.api.process_reading', return_value=[]), \
             patch('routes.api.broadcast_sse') as sse, \
             patch('routes.api.broadcast_alerts'), \
             patch('routes.api.process_automation_for_reading'):
            cur = db.return_value.cursor.return_value
            resp = self.client.post('/api/sensor_data', json=payload)
            self.assertEqual(resp.status_code, 200)

            sql_params = cur.execute.call_args.args[1]
            self.assertEqual(sql_params, (1780000000, None, None, 45.0, 320.5, 6.8, 420, mask))

            pushed = json.loads(sse.call_args.args[0])
            self.assertIsNone(pushed['temp'])
            self.assertIsNone(pushed['air_humi'])
            self.assertEqual(pushed['soil_humi'], 45.0)
            self.assertEqual(pushed['health_mask'], mask)

    def test_stats_handles_partial_null_metrics_without_crashing(self):
        self.login()
        # Simulate temp & air_humi completely NULL (SHT30 offline all 24h) while other 4 metrics exist
        row = (
            None, None, None,
            None, None, None,
            40.0, 55.0, 25.0,
            1200.0, 3500.0, 10.0,
            6.8, 7.1, 6.5,
            450.0, 620.0, 360.0,
        )
        with patch('routes.api.get_db') as db:
            cur = db.return_value.cursor.return_value
            cur.fetchone.return_value = row
            resp = self.client.get('/api/stats')
            self.assertEqual(resp.status_code, 200)
            executed_sql = cur.execute.call_args.args[0]
            self.assertIn('temp >= -40.0 AND temp <= 125.0', executed_sql)
            self.assertIn('co2 >= 1.0 AND co2 <= 2000.0', executed_sql)
            self.assertNotIn('temp', resp.json)
            self.assertNotIn('air_humi', resp.json)
            self.assertEqual(resp.json['soil_humi'], {'avg': 40.0, 'max': 55.0, 'min': 25.0})
            self.assertEqual(resp.json['co2'], {'avg': 450.0, 'max': 620.0, 'min': 360.0})

    def test_latest_and_ai_mask_faulted_and_out_of_bounds_legacy_rows(self):
        self.login()
        # Legacy row: BH1750 faulted (bit0=0 -> light=0.0) and SHT30 stuck-zero (-45.0°C)
        mask = SENSOR_HEALTH_ALL & ~SENSOR_HEALTH_BH1750
        row = (datetime(2026, 12, 26, 12, 0, 0), -45.0, 48.0, 35.0, 0.0, 6.8, 0.0, mask)
        with patch('routes.api.get_db') as db:
            db.return_value.cursor.return_value.fetchone.return_value = row
            resp = self.client.get('/api/latest')
            self.assertEqual(resp.status_code, 200)
            self.assertIsNone(resp.json['temp'])
            self.assertEqual(resp.json['air_humi'], 48.0)
            self.assertIsNone(resp.json['light'])
            self.assertIsNone(resp.json['co2'])
            self.assertEqual(resp.json['health_mask'], mask)

        with patch('routes.ai.get_db') as db:
            db.return_value.cursor.return_value.fetchone.return_value = row
            ai_data = get_latest_sensor_data()
            self.assertIsNotNone(ai_data)
            self.assertIsNone(ai_data['temp'])
            self.assertIsNone(ai_data['light'])
            self.assertIsNone(ai_data['co2'])
            self.assertEqual(ai_data['ph'], 6.8)

    def test_trend_queries_filter_faulted_and_out_of_bounds_values(self):
        self.assertIn('health_mask & 2', healthy_metric_sql('temp'))
        self.assertIn('temp >= -40.0 AND temp <= 125.0', healthy_metric_sql('temp'))
        with self.assertRaises(ValueError):
            healthy_metric_sql('nonexistent')

        class _FakeCursor:
            def __init__(self):
                self.sql = None

            def execute(self, sql, params=None):
                self.sql = sql

            def fetchall(self):
                return []

            def close(self):
                pass

        class _FakeConn:
            def __init__(self):
                self.cur = _FakeCursor()

            def cursor(self):
                return self.cur

        conn_live = _FakeConn()
        query_live_trend(conn_live, ['temp', 'co2'])
        self.assertIn('temp >= -40.0 AND temp <= 125.0', conn_live.cur.sql)
        self.assertIn('co2 >= 1.0 AND co2 <= 2000.0', conn_live.cur.sql)

        conn_bucket = _FakeConn()
        query_bucketed_trend(
            conn_bucket,
            ['temp', 'light'],
            datetime(2026, 12, 26, 11, 0),
            datetime(2026, 12, 26, 12, 0),
            '1 minute',
        )
        self.assertIn('AVG(CASE WHEN (health_mask IS NULL OR (health_mask & 2) <> 0) AND temp >= -40.0 AND temp <= 125.0 THEN temp END)', conn_bucket.cur.sql)
        self.assertIn('light >= 0.0 AND light <= 65535.0', conn_bucket.cur.sql)

    def test_backfill_reading_inserts_and_broadcasts_but_skips_alerts_and_automation(self):
        self.login()
        now_ts = 1798300000
        old_ts = now_ts - 180  # 3 minutes old historical backfill record
        payload = {
            'temp': 36.0,
            'air_humi': 50.0,
            'soil_humi': 15.0,
            'light': 100.0,
            'ph': 6.8,
            'co2': 420,
            'time': old_ts,
            'health': SENSOR_HEALTH_ALL,
        }
        with patch('routes.api._now_unix', return_value=float(now_ts)), \
             patch('routes.api.get_db') as db, \
             patch('routes.api.process_reading', return_value=[{'id': 1}]) as proc_alert, \
             patch('routes.api.broadcast_sse') as sse, \
             patch('routes.api.broadcast_alerts') as bcast_alerts, \
             patch('routes.api.process_automation_for_reading') as proc_auto:
            resp = self.client.post('/api/sensor_data', json=payload)
            self.assertEqual(resp.status_code, 200)
            self.assertTrue(resp.json['is_backfill'])
            proc_alert.assert_not_called()
            bcast_alerts.assert_not_called()
            proc_auto.assert_not_called()

            pushed = json.loads(sse.call_args.args[0])
            self.assertTrue(pushed['is_backfill'])
            self.assertIn('received_at', pushed)

            # /api/latest should report backfill_active=True within 15s of backfill ingest
            row = (datetime.fromtimestamp(old_ts), 36.0, 50.0, 15.0, 100.0, 6.8, 420, SENSOR_HEALTH_ALL)
            db.return_value.cursor.return_value.fetchone.return_value = row
            latest_resp = self.client.get('/api/latest')
            self.assertEqual(latest_resp.status_code, 200)
            self.assertTrue(latest_resp.json['backfill_active'])
            self.assertEqual(
                latest_resp.json['backfill_data_time'],
                datetime.fromtimestamp(old_ts).astimezone().isoformat(),
            )

        # Live reading within 15s should NOT be treated as backfill and MUST trigger alerts & automation
        live_payload = {**payload, 'time': now_ts - 2}
        with patch('routes.api._now_unix', return_value=float(now_ts)), \
             patch('routes.api.get_db'), \
             patch('routes.api.process_reading', return_value=[{'id': 2}]) as proc_alert, \
             patch('routes.api.broadcast_sse') as sse, \
             patch('routes.api.broadcast_alerts') as bcast_alerts, \
             patch('routes.api.process_automation_for_reading') as proc_auto:
            resp = self.client.post('/api/sensor_data', json=live_payload)
            self.assertEqual(resp.status_code, 200)
            self.assertFalse(resp.json['is_backfill'])
            proc_alert.assert_called_once()
            bcast_alerts.assert_called_once_with([{'id': 2}])
            proc_auto.assert_called_once()
            pushed = json.loads(sse.call_args.args[0])
            self.assertFalse(pushed['is_backfill'])


if __name__ == '__main__':
    unittest.main()
