"""Pure threshold automation rule engine with hysteresis & cooldown anti-chatter."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from core.alert_engine import finite_number
from core.device_control import DEVICE_NAMES
from core.ranges import RANGES
from core.sensor_health import is_metric_healthy, parse_health_mask

AUTOMATION_MODES = frozenset({'manual', 'auto'})
RULE_DIRECTIONS = frozenset({'below', 'above'})
VALID_METRICS = frozenset(RANGES.keys())
MIN_COOLDOWN_SECONDS = 0
MAX_COOLDOWN_SECONDS = 3600
IN_FLIGHT_ACK_TIMEOUT_SECONDS = 8

DEVICE_DISPLAY_NAMES = {
    'fan': '通风风机',
    'pump': '灌溉水泵',
    'light': '补光灯',
    'valve': '电磁阀',
    'relay': '扩展继电器',
}


def _fmt_num(value: float) -> str:
    num = float(value)
    if num.is_integer():
        return str(int(num))
    return f'{num:.1f}'


def validate_rule_payload(rule: Any, *, require_id: bool = False) -> dict:
    """Validate and normalize one automation rule payload, raising ValueError on invalid input."""
    if not isinstance(rule, dict):
        raise ValueError('联动规则必须为对象')

    normalized: dict[str, Any] = {}
    if require_id:
        rule_id = rule.get('id')
        if type(rule_id) is not int or rule_id <= 0:
            raise ValueError('联动规则 id 必须为正整数')
        normalized['id'] = rule_id
    elif 'id' in rule and rule['id'] is not None:
        rule_id = rule['id']
        if type(rule_id) is not int or rule_id <= 0:
            raise ValueError('联动规则 id 必须为正整数')
        normalized['id'] = rule_id

    name = rule.get('name')
    if not isinstance(name, str) or not name.strip():
        raise ValueError('规则名称不能为空')
    name = name.strip()
    if len(name) > 64:
        raise ValueError('规则名称长度不能超过 64 个字符')
    normalized['name'] = name

    metric = rule.get('metric')
    if metric not in VALID_METRICS:
        raise ValueError(f'不支持的监测指标：{metric}')
    normalized['metric'] = metric

    device = rule.get('device')
    if device not in DEVICE_NAMES:
        raise ValueError(f'不支持的目标设备：{device}')
    normalized['device'] = device

    direction = rule.get('direction')
    if direction not in RULE_DIRECTIONS:
        raise ValueError('触发方向仅支持 below（低开高关）或 above（高开低关）')
    normalized['direction'] = direction

    trigger_threshold = rule.get('trigger_threshold')
    release_threshold = rule.get('release_threshold')
    if not finite_number(trigger_threshold) or not finite_number(release_threshold):
        raise ValueError('开启阈值与关闭阈值必须为有效数字')
    trigger_val = float(trigger_threshold)
    release_val = float(release_threshold)

    if direction == 'below' and not (trigger_val < release_val):
        raise ValueError(
            f'规则「{name}」为低值触发模式，开启阈值（{_fmt_num(trigger_val)}）必须小于关闭阈值（{_fmt_num(release_val)}），以保留回差区间'
        )
    if direction == 'above' and not (trigger_val > release_val):
        raise ValueError(
            f'规则「{name}」为高值触发模式，开启阈值（{_fmt_num(trigger_val)}）必须大于关闭阈值（{_fmt_num(release_val)}），以保留回差区间'
        )
    normalized['trigger_threshold'] = trigger_val
    normalized['release_threshold'] = release_val

    enabled = rule.get('enabled', True)
    if type(enabled) is not bool:
        raise ValueError('enabled 必须为布尔值')
    normalized['enabled'] = enabled

    cooldown = rule.get('cooldown_seconds', 15)
    if type(cooldown) is not int or cooldown < MIN_COOLDOWN_SECONDS or cooldown > MAX_COOLDOWN_SECONDS:
        raise ValueError(
            f'防抖冷却时间必须为 {MIN_COOLDOWN_SECONDS}~{MAX_COOLDOWN_SECONDS} 秒之间的整数'
        )
    normalized['cooldown_seconds'] = cooldown

    return normalized


def evaluate_single_rule(rule: dict, reading: dict) -> tuple[int | None, str | None, bool]:
    """
    Evaluate one hysteresis rule against a sensor reading.

    Returns:
        (desired_state, reason_text, has_valid_metric)
        - desired_state: 1 (turn ON), 0 (turn OFF), or None (in hysteresis deadband / disabled / missing)
        - reason_text: human-readable trigger description when desired_state is 0 or 1
        - has_valid_metric: True if the rule is enabled and reading contains a finite value for rule['metric']
    """
    if not rule.get('enabled'):
        return None, None, False

    metric = rule['metric']
    raw_health = reading.get('health_mask') if 'health_mask' in reading else reading.get('health')
    if not is_metric_healthy(metric, parse_health_mask(raw_health)):
        return None, None, False

    raw_value = reading.get(metric)
    if not finite_number(raw_value):
        return None, None, False

    value = float(raw_value)
    trigger = float(rule['trigger_threshold'])
    release = float(rule['release_threshold'])
    direction = rule['direction']
    metric_meta = RANGES.get(metric, {'name': metric, 'unit': ''})
    metric_name = metric_meta['name']
    unit = metric_meta['unit']
    device_label = DEVICE_DISPLAY_NAMES.get(rule['device'], rule['device'])

    if direction == 'below':
        if value < trigger:
            reason = (
                f'{metric_name} {_fmt_num(value)}{unit} < {_fmt_num(trigger)}{unit}'
                f'，自动开启{device_label}'
            )
            return 1, reason, True
        if value > release:
            reason = (
                f'{metric_name} {_fmt_num(value)}{unit} > {_fmt_num(release)}{unit}'
                f'，自动关闭{device_label}'
            )
            return 0, reason, True
        return None, None, True

    if direction == 'above':
        if value > trigger:
            reason = (
                f'{metric_name} {_fmt_num(value)}{unit} > {_fmt_num(trigger)}{unit}'
                f'，自动开启{device_label}'
            )
            return 1, reason, True
        if value < release:
            reason = (
                f'{metric_name} {_fmt_num(value)}{unit} < {_fmt_num(release)}{unit}'
                f'，自动关闭{device_label}'
            )
            return 0, reason, True
        return None, None, True

    return None, None, False


def _truncate_actor(text: str, limit: int = 64) -> str:
    if len(text) <= limit:
        return text
    return f'{text[:limit - 3]}...'


def _parse_dt(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None
    return None


def _align_datetimes(a: datetime, b: datetime) -> tuple[datetime, datetime]:
    if a.tzinfo is not None and b.tzinfo is None:
        return a.replace(tzinfo=None), b
    if a.tzinfo is None and b.tzinfo is not None:
        return a, b.replace(tzinfo=None)
    return a, b


def resolve_effective_device_state(
    device_state_row: dict | None,
    now: datetime | None = None,
) -> int | None:
    """
    Resolve a device's current effective state (0, 1, or None if unknown).

    If a command was issued more recently than the last ACK, honor last_cmd_state
    within IN_FLIGHT_ACK_TIMEOUT_SECONDS so in-flight commands are not re-triggered
    before hardware ACK returns. If a device that previously confirmed ACKs still
    has no new ACK after IN_FLIGHT_ACK_TIMEOUT_SECONDS, fall back to the confirmed
    ACK state so automation can retry a dropped command once cooldown expires.
    If the latest ACK explicitly failed (ack_ok is False) after the last command,
    return None so the engine knows the hardware did not confirm the state.
    """
    if not device_state_row:
        return None

    last_cmd_state = device_state_row.get('last_cmd_state')
    last_cmd_at = _parse_dt(device_state_row.get('last_cmd_at'))
    ack_state = device_state_row.get('ack_state')
    ack_ok = device_state_row.get('ack_ok')
    ack_at = _parse_dt(device_state_row.get('ack_at'))

    if last_cmd_state is not None:
        if ack_at is None:
            return int(last_cmd_state)
        if last_cmd_at is not None:
            cmd_dt, ack_dt = _align_datetimes(last_cmd_at, ack_at)
            if cmd_dt > ack_dt:
                if now is None:
                    return int(last_cmd_state)
                cmd_dt_now, now_dt = _align_datetimes(last_cmd_at, now)
                elapsed = (now_dt - cmd_dt_now).total_seconds()
                if elapsed < IN_FLIGHT_ACK_TIMEOUT_SECONDS:
                    return int(last_cmd_state)
                # In-flight command timed out without ACK: fall through to real confirmed ACK state.

    if ack_ok is True and ack_state is not None:
        return int(ack_state)

    if ack_ok is False and ack_at is not None:
        # OFF command failed on hardware: treat device as still ON (1) so automation retries OFF.
        # ON command failed on hardware: return None so automation retries ON without spamming OFF.
        if ack_state == 0:
            return 1
        return None

    if last_cmd_state is not None:
        return int(last_cmd_state)

    return None


def _is_in_cooldown(rule: dict, now: datetime) -> bool:
    cooldown = int(rule.get('cooldown_seconds') or 0)
    if cooldown <= 0:
        return False
    last_triggered = _parse_dt(rule.get('last_triggered_at'))
    if last_triggered is None:
        return False
    last_dt, now_dt = _align_datetimes(last_triggered, now)
    elapsed = (now_dt - last_dt).total_seconds()
    return 0 <= elapsed < cooldown


def evaluate_automation(
    mode: str,
    rules: list[dict],
    reading: dict,
    device_states: dict[str, dict],
    now: datetime,
) -> list[dict]:
    """
    Evaluate all enabled automation rules against one sensor reading.

    Rules targeting the same device are aggregated safely:
      - If any enabled rule requests ON (1), target state is 1.
      - Target state is OFF (0) only if at least one enabled rule with valid data
        requests OFF and no enabled rule with valid data requests ON or holds deadband.
      - If current effective state already equals target state, no command is emitted.
      - If target state is OFF (0) and device state is unknown (None), no spurious OFF is sent.
      - Cooldown suppresses rapid flip-flops within cooldown_seconds of the last trigger.
    """
    if mode != 'auto':
        return []

    grouped: dict[str, list[dict]] = {}
    for rule in rules:
        if not rule.get('enabled'):
            continue
        device = rule.get('device')
        if device not in DEVICE_NAMES:
            continue
        grouped.setdefault(device, []).append(rule)

    actions: list[dict] = []
    for device, device_rules in grouped.items():
        on_matches: list[tuple[dict, str]] = []
        off_matches: list[tuple[dict, str]] = []
        deadband_count = 0

        for rule in device_rules:
            desired, reason, has_valid = evaluate_single_rule(rule, reading)
            if not has_valid:
                continue
            if desired == 1 and reason:
                on_matches.append((rule, reason))
            elif desired == 0 and reason:
                off_matches.append((rule, reason))
            else:
                deadband_count += 1

        if on_matches:
            target_state = 1
            # Filter to rules not currently in cooldown so an urgent non-cooldown rule
            # is never blocked just because another matching rule is still cooling down.
            driving = [(rule, reason) for rule, reason in on_matches if not _is_in_cooldown(rule, now)]
            if not driving:
                continue
        elif off_matches and deadband_count == 0:
            target_state = 0
            driving = off_matches
            # Suppress OFF if any driving rule is still inside its cooldown window.
            if any(_is_in_cooldown(rule, now) for rule, _ in driving):
                continue
        else:
            continue

        current_state = resolve_effective_device_state(device_states.get(device), now=now)
        if current_state == target_state:
            continue
        if target_state == 0 and current_state is None:
            continue

        rule_ids = [rule['id'] for rule, _ in driving if rule.get('id') is not None]
        rule_names = _truncate_actor(' / '.join(rule['name'] for rule, _ in driving))
        reasons = '；'.join(reason for _, reason in driving)

        actions.append({
            'device': device,
            'state': target_state,
            'rule_ids': rule_ids,
            'rule_name': rule_names,
            'reason': reasons,
        })

    return actions
