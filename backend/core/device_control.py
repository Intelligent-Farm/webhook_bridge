"""Publish strict single-device control commands to the hardware MQTT topic."""
import json
import threading

from paho.mqtt import publish as mqtt_publish

from config import MQTT_CONTROL_CONFIG


DEVICE_NAMES = frozenset({'fan', 'pump', 'light', 'valve', 'relay'})
_publish_lock = threading.Lock()


def publish_device_command(device: str, state: int) -> str:
    """Publish one command and return the exact JSON payload sent to MQTT."""
    payload = json.dumps({'device': device, 'state': state}, separators=(',', ':'))
    username = MQTT_CONTROL_CONFIG['username']
    auth = None
    if username:
        auth = {'username': username, 'password': MQTT_CONTROL_CONFIG['password']}

    # Serialize commands in this process so the hardware receives discrete messages in order.
    with _publish_lock:
        mqtt_publish.single(
            MQTT_CONTROL_CONFIG['topic'],
            payload,
            qos=1,
            retain=False,
            hostname=MQTT_CONTROL_CONFIG['host'],
            port=MQTT_CONTROL_CONFIG['port'],
            keepalive=MQTT_CONTROL_CONFIG['keepalive'],
            auth=auth,
        )
    return payload
