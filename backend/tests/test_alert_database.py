"""Real PostgreSQL tests, isolated in a randomly named temporary schema.

Set ALERT_TEST_DSN to an explicitly selected test database. Never uses .env DB.
Normal unit-test runs skip these tests when that variable is not supplied.
"""
import os
import sys
import time
import unittest
import uuid
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import psycopg2
from psycopg2 import sql

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core import alert_store as store
from init_alerts import initialize


@unittest.skipUnless(os.getenv('ALERT_TEST_DSN'), 'ALERT_TEST_DSN not set; requires an isolated test database')
class AlertDatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.conn = psycopg2.connect(os.environ['ALERT_TEST_DSN'], connect_timeout=5)
        cls.schema = 'alert_test_' + uuid.uuid4().hex
        with cls.conn.cursor() as cur:
            cur.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(cls.schema)))
            cur.execute(sql.SQL('SET search_path TO {}').format(sql.Identifier(cls.schema)))
        initialize(cls.conn)
        with cls.conn.cursor() as cur:
            cur.execute('CREATE TABLE sensor_data (time TIMESTAMP, temp FLOAT)')
        cls.conn.commit()

    @classmethod
    def tearDownClass(cls):
        cls.conn.rollback()
        with cls.conn.cursor() as cur:
            cur.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(sql.Identifier(cls.schema)))
        cls.conn.commit()
        cls.conn.close()

    def setUp(self):
        self.conn.rollback()
        with self.conn.cursor() as cur:
            cur.execute('DELETE FROM environmental_alert_rule_changes')
            cur.execute('DELETE FROM environmental_alerts')
            cur.execute("UPDATE environmental_alert_rules SET state='{}', enabled=true, trigger_seconds=60, recovery_seconds=30,version=1,updated_at=NULL,updated_by=NULL")
        self.conn.commit()
        self.db_patch = patch('core.alert_store.get_db', return_value=self.conn)
        self.db_patch.start()
        self.addCleanup(self.db_patch.stop)
        self.base = int(time.time()) - 200

    def feed(self, seconds, temp=30):
        at = self.base + seconds
        result = store.process_reading(self.conn, dict(time=at, temp=temp, air_humi=60, soil_humi=50, light=5000, ph=7, co2=600), received_at=at)
        self.conn.commit()
        return result

    def trigger(self):
        for at in (0, 20, 40):
            self.feed(at)
        return self.feed(60)[0]['id']

    def test_schema_initialization_is_repeatable_without_resetting_records(self):
        alert_id = self.trigger()
        initialize(self.conn)
        self.conn.commit()
        self.assertEqual(store.summary()['unconfirmed'], 1)
        self.assertEqual(store.detail(alert_id)['id'], alert_id)
        self.assertEqual(len(store.get_rules()), 6)

    def test_rule_can_be_edited_before_the_first_sensor_reading(self):
        rules = store.get_rules()
        next(r for r in rules if r['metric'] == 'temp')['trigger_seconds'] = 10
        store.update_rules(rules, 1, '甲')
        self.assertEqual(self.feed(0), [])
        self.assertEqual(len(self.feed(10)), 1)

    def test_shared_ack_is_idempotent_and_survives_subsequent_ingestion(self):
        alert_id = self.trigger()
        first = store.acknowledge(alert_id, 1, '已检查', 1, '甲')
        second = store.acknowledge(alert_id, 1, '另一个处理', 2, '乙')
        self.assertEqual(first['acknowledged_by'], second['acknowledged_by'])
        self.assertEqual(first['note'], second['note'])
        self.feed(70)
        record = store.detail(alert_id)
        self.assertEqual(record['acknowledged_by'], '甲')
        self.assertEqual(record['status'], 'active')
        self.assertEqual(store.summary()['unconfirmed'], 0)
        self.assertEqual([e['kind'] for e in record['events']], ['triggered', 'acknowledged'])

    def test_simultaneous_users_keep_one_authoritative_confirmation(self):
        alert_id = self.trigger()
        local = threading.local()
        gate = threading.Barrier(2)

        def confirm(actor):
            conn = psycopg2.connect(os.environ['ALERT_TEST_DSN'], connect_timeout=5)
            local.conn = conn
            try:
                with conn.cursor() as cur:
                    cur.execute(sql.SQL('SET search_path TO {}').format(sql.Identifier(self.schema)))
                    cur.execute("SET statement_timeout = '5s'")
                conn.commit()
                gate.wait(timeout=5)
                return store.acknowledge(alert_id, 1, actor + '已检查', 1 if actor == '甲' else 2, actor)
            finally:
                conn.close()

        with patch('core.alert_store.get_db', side_effect=lambda: local.conn):
            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(confirm, actor) for actor in ('甲', '乙')]
                results = [f.result(timeout=10) for f in futures]
        self.assertEqual(results[0]['acknowledged_by'], results[1]['acknowledged_by'])
        self.assertEqual(results[0]['note'], results[1]['note'])
        self.assertEqual([e['kind'] for e in store.detail(alert_id)['events']].count('acknowledged'), 1)

    def test_escalation_cannot_be_acknowledged_using_old_version(self):
        alert_id = self.trigger()
        store.acknowledge(alert_id, 1, '观察', 1, '甲')
        for at in (70, 90, 110, 130):
            self.feed(at, 40)
        with self.assertRaises(store.Conflict):
            store.acknowledge(alert_id, 1, '', 2, '乙')
        self.conn.rollback()
        record = store.detail(alert_id)
        self.assertEqual(record['version'], 2)
        self.assertIsNone(record['acknowledged_at'])
        self.assertEqual(len(record['events']), 3)
        self.assertEqual(store.summary()['unconfirmed'], 1)

    def test_recovered_unacknowledged_records_still_count(self):
        alert_id = self.trigger()
        for at in (70, 90, 100):
            self.feed(at, 24)
        self.assertEqual(store.summary(), dict(unconfirmed=1, active_metrics=[]))
        record = store.detail(alert_id)
        self.assertEqual(record['status'], 'recovered')
        self.assertFalse(record['waiting_for_data'])

    def test_filters_pagination_and_empty_page_have_correct_totals(self):
        self.trigger()
        for at in (70, 90, 110, 130):
            self.feed(at, 12)
        data = store.list_alerts(store.validate_filters({'metric': 'temp', 'page_size': '1'}))
        self.assertEqual(data['total'], 2)
        self.assertEqual(len(data['items']), 1)
        empty = store.list_alerts(store.validate_filters({'page': '3', 'page_size': '1'}))
        self.assertEqual(empty['total'], 2)
        self.assertEqual(empty['items'], [])
        critical = store.list_alerts(store.validate_filters({'level': 'critical'}))
        self.assertEqual(critical['total'], 0)

    def test_rule_change_resets_timing_and_is_audited_without_noop_rewrites(self):
        self.feed(0)
        self.feed(30)
        rules = store.get_rules()
        next(r for r in rules if r['metric'] == 'temp')['recovery_seconds'] = 20
        updated = store.update_rules(rules, 1, '甲')
        temp = next(r for r in updated if r['metric'] == 'temp')
        self.assertEqual(temp['version'], 2)
        self.assertEqual(temp['updated_by'], '甲')
        self.assertEqual(self.feed(60), [])
        with self.assertRaises(store.Conflict):
            store.update_rules(rules, 2, '乙')
        self.conn.rollback()
        store.update_rules(updated, 2, '乙')
        with self.conn.cursor() as cur:
            cur.execute('SELECT count(*) FROM environmental_alert_rule_changes')
            self.assertEqual(cur.fetchone()[0], 1)

    def test_rollback_discards_alert_and_pending_state_together(self):
        for at in (0, 20, 40):
            self.feed(at)
        at = self.base + 60
        with self.conn.cursor() as cur:
            cur.execute('INSERT INTO sensor_data (time,temp) VALUES (to_timestamp(%s),%s)', (at, 30))
        notices = store.process_reading(self.conn, dict(time=at, temp=30), received_at=at)
        self.assertEqual(len(notices), 1)
        self.conn.rollback()
        with self.conn.cursor() as cur:
            cur.execute('SELECT count(*) FROM sensor_data')
            self.assertEqual(cur.fetchone()[0], 0)
        self.assertEqual(store.summary()['unconfirmed'], 0)
        self.assertEqual(len(self.feed(60)), 1)

    def test_waiting_for_data_is_computed_even_without_new_readings(self):
        alert_id = self.trigger()
        record = store.detail(alert_id)
        self.assertTrue(record['waiting_for_data'])
        self.assertEqual(record['current_state'], 'unknown')
        self.assertIsNone(record['recovered_at'])


if __name__ == '__main__':
    unittest.main()
