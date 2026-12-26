"""5-channel STM32 sensor health bitmask and datasheet physical-bounds helpers."""
from __future__ import annotations

import math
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

# Hardware datasheet hard operating/output bounds for each sensor metric
SENSOR_PHYSICAL_BOUNDS: dict[str, tuple[float, float]] = {
    'temp': (-40.0, 125.0),     # SHT30-DIS specified temperature range (°C)
    'air_humi': (0.0, 100.0),   # SHT30-DIS specified humidity range (%RH)
    'soil_humi': (0.0, 100.0),  # SH393 normalized soil moisture (%)
    'light': (0.0, 65535.0),    # BH1750FVI 16-bit digital range (lx)
    'ph': (0.0, 14.0),          # PH4052 / E-201-C electrode range (pH)
    'co2': (1.0, 2000.0),       # JW01 datasheet max 2000 ppm; 0 ppm is uninitialized/faulted legacy reading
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


def is_within_physical_bounds(metric: str, value: Any) -> bool:
    """Return True if value is a finite number within the sensor datasheet's physical bounds."""
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    val = float(value)
    if not math.isfinite(val):
        return False
    bounds = SENSOR_PHYSICAL_BOUNDS.get(metric)
    if bounds is None:
        return True
    low, high = bounds
    return low <= val <= high


def mask_faulted_metrics(reading: dict[str, Any], health_mask: int | None) -> dict[str, Any]:
    """Return a copy of reading with faulted or out-of-datasheet metrics replaced by None."""
    sanitized = dict(reading)
    for metric in METRIC_HEALTH_BIT:
        if not is_metric_healthy(metric, health_mask):
            sanitized[metric] = None
        elif metric in sanitized and sanitized[metric] is not None and not is_within_physical_bounds(metric, sanitized[metric]):
            sanitized[metric] = None
    return sanitized


def healthy_metric_sql(metric: str) -> str:
    """Return a PostgreSQL CASE expression that nulls faulted or out-of-datasheet readings."""
    if metric not in METRIC_HEALTH_BIT or metric not in SENSOR_PHYSICAL_BOUNDS:
        raise ValueError(f"Unknown sensor metric: {metric}")
    bit = METRIC_HEALTH_BIT[metric]
    low, high = SENSOR_PHYSICAL_BOUNDS[metric]
    return (
        f"CASE WHEN (health_mask IS NULL OR (health_mask & {bit}) <> 0) "
        f"AND {metric} >= {low} AND {metric} <= {high} THEN {metric} END"
    )
