"""MQTT device command contract tests."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.device_control import publish_device_command


class DeviceControlPublisher(unittest.TestCase):
    def test_publishes_the_exact_hardware_json_with_qos_one(self):
        with patch('core.device_control.mqtt_publish.single') as publish:
            payload = publish_device_command('relay', 0)

        self.assertEqual(payload, '{"device":"relay","state":0}')
        self.assertEqual(publish.call_args.args[:2], ('farm/control/set', payload))
        self.assertEqual(publish.call_args.kwargs['qos'], 1)
        self.assertFalse(publish.call_args.kwargs['retain'])


if __name__ == '__main__':
    unittest.main()
