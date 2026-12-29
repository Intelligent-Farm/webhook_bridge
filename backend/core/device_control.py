"""Publish strict single-device control commands and track hardware ACK states."""
from datetime import datetime
import json
import threading

from paho.mqtt import publish as mqtt_publish

from config import MQTT_CONTROL_CONFIG


DEVICE_NAMES = frozenset({'fan', 'pump', 'light', 'valve', 'relay'})
EDGE_MAX_RULES = 8
EDGE_RULES_PAYLOAD_MAX_BYTES = 255
_EDGE_METRIC_CODES = {
    'temp': 0,
    'air_humi': 1,
    'soil_humi': 2,
    'light': 3,
    'ph': 4,
    'co2': 5,
}
_EDGE_DEVICE_CODES = {
    'fan': 1,
    'pump': 2,
    'light': 3,
    'valve': 4,
    'relay': 5,
}
_EDGE_DIRECTION_CODES = {
    'below': 0,
    'above': 1,
}
_publish_lock = threading.Lock()
_ack_lock = threading.Lock()
_device_acks: dict[str, dict] = {}


def _mqtt_auth() -> dict | None:
    username = MQTT_CONTROL_CONFIG['username']
    if username:
        return {'username': username, 'password': MQTT_CONTROL_CONFIG['password']}
    return None


def publish_device_command(device: str, state: int) -> str:
    """Publish one command and return the exact JSON payload sent to MQTT."""
    payload = json.dumps({'device': device, 'state': state}, separators=(',', ':'))
    auth = _mqtt_auth()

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


def encode_edge_rules_payload(mode: str, rules: list[dict] | None) -> str:
    """Encode cloud automation mode & enabled rules into compact JSON for STM32 gateway Flash."""
    mode_code = 1 if mode == 'auto' else 0
    encoded_rules: list[list[int]] = []

    for rule in rules or []:
        if not isinstance(rule, dict) or not rule.get('enabled', False):
            continue
        metric_code = _EDGE_METRIC_CODES.get(rule.get('metric'))
        device_code = _EDGE_DEVICE_CODES.get(rule.get('device'))
        dir_code = _EDGE_DIRECTION_CODES.get(rule.get('direction'))
        if metric_code is None or device_code is None or dir_code is None:
            continue
        try:
            trig_x10 = int(round(float(rule['trigger_threshold']) * 10.0))
            rel_x10 = int(round(float(rule['release_threshold']) * 10.0))
            cool_s = max(0, min(3600, int(rule.get('cooldown_seconds', 15))))
        except (KeyError, TypeError, ValueError):
            continue
        if dir_code == 0 and not (trig_x10 < rel_x10):
            continue
        if dir_code == 1 and not (trig_x10 > rel_x10):
            continue

        candidate = encoded_rules + [[metric_code, device_code, dir_code, trig_x10, rel_x10, cool_s]]
        payload = json.dumps({'m': mode_code, 'r': candidate}, separators=(',', ':'))
        if len(candidate) > EDGE_MAX_RULES or len(payload.encode('utf-8')) > EDGE_RULES_PAYLOAD_MAX_BYTES:
            break
        encoded_rules = candidate

    return json.dumps({'m': mode_code, 'r': encoded_rules}, separators=(',', ':'))


def publish_edge_rules(mode: str, rules: list[dict] | None) -> str:
    """Publish retained compact automation ruleset to MQTT for offline gateway edge autonomy."""
    payload = encode_edge_rules_payload(mode, rules)
    auth = _mqtt_auth()

    with _publish_lock:
        mqtt_publish.single(
            MQTT_CONTROL_CONFIG['rules_topic'],
            payload,
            qos=1,
            retain=True,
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
