"""Publish strict single-device control commands and track hardware ACK states."""
from datetime import datetime
import json
import threading

from paho.mqtt import publish as mqtt_publish

from config import MQTT_CONTROL_CONFIG


DEVICE_NAMES = frozenset({'fan', 'pump', 'light', 'valve', 'relay'})
_publish_lock = threading.Lock()
_ack_lock = threading.Lock()
_device_acks: dict[str, dict] = {}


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


def record_device_ack(device: str, state: int, ok: int, received_at: str | None = None) -> dict:
    """Store and return the latest hardware execution ACK for a device."""
    record = {
        'device': device,
        'state': state,
        'ok': bool(ok),
        'received_at': received_at or datetime.now().isoformat(timespec='seconds'),
    }
    with _ack_lock:
        _device_acks[device] = record
    return dict(record)


def get_device_acks() -> dict[str, dict]:
    """Return a snapshot of all recorded hardware execution ACKs."""
    with _ack_lock:
        return {device: dict(info) for device, info in _device_acks.items()}


def clear_device_acks() -> None:
    """Clear in-memory ACK cache (primarily for unit tests)."""
    with _ack_lock:
        _device_acks.clear()
