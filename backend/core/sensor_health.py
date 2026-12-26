"""5-channel STM32 sensor health bitmask helpers shared by ingestion, alerts, and automation."""
from __future__ import annotations

from typing import Any

SENSOR_HEALTH_BH1750 = 1 << 0  # bit0: light (BH1750)
SENSOR_HEALTH_SHT30 = 1 << 1   # bit1: temp & air_humi (SHT30)
SENSOR_HEALTH_SH393 = 1 << 2   # bit2: soil_humi (SH393)
SENSOR_HEALTH_JW01 = 1 << 3    # bit3: co2 (JW01)
SENSOR_HEALTH_PH4052 = 1 << 4  # bit4: ph (PH4052)
SENSOR_HEALTH_ALL = 0x1F
SENSOR_HEALTH_CHANNEL_COUNT = 5

METRIC_HEALTH_BIT: dict[str, int] = {
    'light': SENSOR_HEALTH_BH1750,
    'temp': SENSOR_HEALTH_SHT30,
    'air_humi': SENSOR_HEALTH_SHT30,
    'soil_humi': SENSOR_HEALTH_SH393,
    'co2': SENSOR_HEALTH_JW01,
    'ph': SENSOR_HEALTH_PH4052,
}


def parse_health_mask(raw: Any) -> int | None:
    """Validate an optional 5-bit sensor health mask (0..31); return None if absent or invalid."""
    if raw is None or type(raw) is bool:
        return None
    if type(raw) is int and 0 <= raw <= SENSOR_HEALTH_ALL:
        return raw
    return None


def is_metric_healthy(metric: str, health_mask: int | None) -> bool:
    """Return True if the metric's backing sensor is healthy (or if legacy reading omits health_mask)."""
    if health_mask is None:
        return True
    bit = METRIC_HEALTH_BIT.get(metric)
    if bit is None:
        return True
    return bool(health_mask & bit)


def mask_faulted_metrics(reading: dict[str, Any], health_mask: int | None) -> dict[str, Any]:
    """Return a copy of reading with faulted metrics replaced by None so alerts/rules ignore bogus 0.0."""
    if health_mask is None:
        return dict(reading)
    sanitized = dict(reading)
    for metric in METRIC_HEALTH_BIT:
        if not is_metric_healthy(metric, health_mask):
            sanitized[metric] = None
    return sanitized
