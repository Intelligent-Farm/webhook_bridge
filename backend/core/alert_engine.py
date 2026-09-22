"""Pure, persisted alert state machine. All times are UTC epoch seconds.

Both source time and receipt time must establish continuity. No browser or
background timer is required: a fresh reading supplies evidence of duration.
"""
from copy import deepcopy
import math

from core.ranges import RANGES, get_min_max

FRESHNESS_SECONDS = 35
FUTURE_TOLERANCE_SECONDS = 5


def finite_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def classify(metric, value):
    if not finite_number(value):
        return 'unknown', None
    for band in RANGES[metric]['bands']:
        cap = band['max']
        if cap is None or value < cap or (band.get('inclusive', True) and value == cap):
            low, _ = get_min_max(metric)
            return band['state'], None if band['state'] == 'good' else ('low' if value < low else 'high')


def reset_timers(state):
    """Reset only unfinished timing; active incidents remain authoritative."""
    state.setdefault('active', {})
    state['pending'] = None
    state['recovery'] = None
    state['severe'] = {}


def timer(sample, received):
    return {'since': received, 'sample_since': sample}


def elapsed(start, sample, received, seconds):
    return (received - start['since'] >= seconds
            and sample - start['sample_since'] >= seconds)


def event(record, kind, at, actor=None, note=None):
    record['events'].append(dict(kind=kind, at=at, actor=actor, note=note))


def advance(previous, value, sample_time, now, rule):
    """Return (new state, changed incident objects, newly triggered/upgraded).

    New incident ids are None; persistence assigns ids in the returned objects
    before serializing state. An incident occurs at most once in changed.
    """
    state = dict(active={}, pending=None, recovery=None, severe={})
    state.update(deepcopy(previous))
    active = state['active']
    if not finite_number(sample_time) or not finite_number(now):
        return state, [], []
    # Out-of-order/duplicate samples cannot overwrite current state or timers.
    if state.get('last_sample') is not None and sample_time <= state['last_sample']:
        return state, [], []
    fresh = -FUTURE_TOLERANCE_SECONDS <= now - sample_time <= FRESHNESS_SECONDS
    band, direction = classify(rule['metric'], value)
    if not fresh:
        band, direction = 'unknown', None
    if (not fresh or band == 'unknown'
            or (state.get('last_sample') is not None and sample_time - state['last_sample'] > FRESHNESS_SECONDS)
            or (state.get('last_received') is not None and now - state['last_received'] > FRESHNESS_SECONDS)):
        reset_timers(state)
    # Do not let future-dated bad input poison the high-water mark.
    if fresh:
        state['last_sample'] = sample_time
        state['last_received'] = now
    updates = list(active.values())
    notices = []
    for record in updates:
        record['current_state'] = band
        record['current_value'] = value if band != 'unknown' else None
        if band != 'unknown':
            record['last_seen_at'] = sample_time
            record['last_received_at'] = now
        if record['direction'] == direction:
            record['last_value'] = value
            extreme = min if direction == 'low' else max
            record['extreme_value'] = extreme(record['extreme_value'], value)
    if band == 'unknown':
        return state, updates, notices
    if band == 'good':
        state['pending'] = None
        state['severe'] = {}
        if active:
            state['recovery'] = state.get('recovery') or timer(sample_time, now)
            if elapsed(state['recovery'], sample_time, now, rule['recovery_seconds']):
                for record in updates:
                    record.update(status='recovered', recovered_at=sample_time)
                    event(record, 'recovered', sample_time)
                state['active'] = {}
                state['recovery'] = None
        return state, updates, notices

    state['recovery'] = None
    # A different direction or any non-severe sample interrupts escalation.
    state['severe'] = {key: start for key, start in state['severe'].items()
                       if key == direction and band == 'alert'}
    if band == 'alert':
        state['severe'].setdefault(direction, timer(sample_time, now))
    severe_ready = (direction in state['severe'] and elapsed(
        state['severe'][direction], sample_time, now, rule['trigger_seconds']))
    if direction in active:
        state['pending'] = None
        record = active[direction]
        if severe_ready and record['level'] == 'warning':
            record.update(level='critical', version=record['version'] + 1,
                          acknowledged_at=None, acknowledged_by=None, acknowledged_by_id=None, note='')
            event(record, 'escalated', sample_time)
            notices.append(record)
    elif rule['enabled']:
        pending = state['pending']
        if pending is None or pending['direction'] != direction:
            pending = dict(**timer(sample_time, now), direction=direction, extreme=value)
            state['pending'] = pending
        extreme = min if direction == 'low' else max
        pending['extreme'] = extreme(pending['extreme'], value)
        if elapsed(pending, sample_time, now, rule['trigger_seconds']):
            record = dict(
                id=None, metric=rule['metric'], direction=direction,
                level='critical' if severe_ready else 'warning', status='active',
                started_at=pending['sample_since'], triggered_at=sample_time,
                last_seen_at=sample_time, last_received_at=now,
                last_value=value, extreme_value=pending['extreme'],
                current_value=value, current_state=band, recovered_at=None,
                acknowledged_at=None, acknowledged_by=None, note='', version=1,
                range=deepcopy(RANGES[rule['metric']]), events=[],
            )
            event(record, 'triggered', sample_time)
            active[direction] = record
            updates.append(record)
            notices.append(record)
            state['pending'] = None
    else:
        state['pending'] = None
    return state, updates, notices
