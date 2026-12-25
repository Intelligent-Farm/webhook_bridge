"""MQTT device command & PostgreSQL persistence contract tests."""
from datetime import datetime
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.device_control import publish_device_command
from core.device_control_store import (
    fetch_device_acks,
    fetch_device_control_logs,
    save_device_ack,
    save_device_command,
)


class DeviceControlPublisher(unittest.TestCase):
    def test_publishes_the_exact_hardware_json_with_qos_one(self):
        with patch('core.device_control.mqtt_publish.single') as publish:
            payload = publish_device_command('relay', 0)

        self.assertEqual(payload, '{"device":"relay","state":0}')
        self.assertEqual(publish.call_args.args[:2], ('farm/control/set', payload))
        self.assertEqual(publish.call_args.kwargs['qos'], 1)
        self.assertFalse(publish.call_args.kwargs['retain'])

    def test_store_persists_command_and_ack_and_maps_rows(self):
        conn = MagicMock()
        cur = conn.cursor.return_value.__enter__.return_value

        save_device_command(conn, 'fan', 1, actor='dean3002')
        self.assertEqual(cur.execute.call_count, 2)
        self.assertIn('device_control_state', cur.execute.call_args_list[0].args[0])
        self.assertIn('device_control_logs', cur.execute.call_args_list[1].args[0])

        cur.execute.reset_mock()
        save_device_ack(conn, 'fan', 1, True, '2026-12-26T00:15:00')
        self.assertEqual(cur.execute.call_count, 2)
        self.assertIn('ack_state', cur.execute.call_args_list[0].args[0])
        self.assertIn("'ack'", cur.execute.call_args_list[1].args[0])

        cur.fetchall.return_value = [
            ('fan', 1, True, datetime(2026, 12, 26, 0, 15, 0)),
        ]
        acks = fetch_device_acks(conn)
        self.assertEqual(acks['fan'], {
            'device': 'fan',
            'state': 1,
            'ok': True,
            'received_at': '2026-12-26T00:15:00',
        })

        cur.fetchall.return_value = [
            (7, datetime(2026, 12, 26, 0, 15, 0), 'fan', 'ack', 1, True, 'hardware'),
            (6, datetime(2026, 12, 26, 0, 14, 59), 'fan', 'command', 1, None, 'dean3002'),
        ]
        logs = fetch_device_control_logs(conn, device='fan', limit=20)
        self.assertEqual(len(logs), 2)
        self.assertEqual(logs[0]['event_type'], 'ack')
        self.assertEqual(logs[1]['actor'], 'dean3002')


if __name__ == '__main__':
    unittest.main()
