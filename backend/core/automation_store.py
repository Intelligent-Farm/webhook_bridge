"""PostgreSQL persistence & live dispatch service for smart threshold automation."""
from __future__ import annotations

from datetime import datetime
import threading
import uuid

from core.automation_engine import (
    AUTOMATION_MODES,
    evaluate_automation,
    validate_rule_payload,
)
from core.device_control import publish_device_command
from core.device_control_store import (
    SOURCE_LABELS,
    fetch_device_states,
    save_device_command,
)
from core.log_store import record_monitoring_log_safe
from core.logger import log_error, log_info, log_warning
from core.sse import broadcast_device_command

_automation_lock = threading.Lock()


def _serialize_rule(row, *, preserve_datetime: bool = False) -> dict:
    last_triggered = row[10]
    if last_triggered and not preserve_datetime:
        last_triggered = last_triggered.isoformat(timespec='seconds')
    return {
        'id': int(row[0]),
        'rule_key': row[1],
        'name': row[2],
        'metric': row[3],
        'device': row[4],
        'direction': row[5],
        'trigger_threshold': float(row[6]),
        'release_threshold': float(row[7]),
        'enabled': bool(row[8]),
        'cooldown_seconds': int(row[9]),
        'last_triggered_at': last_triggered,
        'last_action_state': int(row[11]) if row[11] is not None else None,
        'updated_at': row[12].isoformat(timespec='seconds') if row[12] else None,
        'updated_by': row[13],
    }


def fetch_automation_mode(conn) -> str:
    """Return the current global control mode ('manual' or 'auto')."""
    with conn.cursor() as cur:
        cur.execute("SELECT mode FROM automation_config WHERE id = 1")
        row = cur.fetchone()
    if row and row[0] in AUTOMATION_MODES:
        return row[0]
    return 'manual'


def fetch_automation_config(
    conn,
    *,
    for_update: bool = False,
    preserve_datetime: bool = False,
) -> dict:
    """Return global mode and all configured threshold automation rules."""
    lock_clause = " FOR UPDATE" if for_update else ""
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT mode, updated_at, updated_by
            FROM automation_config
            WHERE id = 1{lock_clause}
            """
        )
        cfg_row = cur.fetchone()

        cur.execute(
            """
            SELECT id, rule_key, name, metric, device, direction,
                   trigger_threshold, release_threshold, enabled,
                   cooldown_seconds, last_triggered_at, last_action_state,
                   updated_at, updated_by
            FROM automation_rules
            ORDER BY id ASC
            """
        )
        rule_rows = cur.fetchall()

    mode = cfg_row[0] if cfg_row and cfg_row[0] in AUTOMATION_MODES else 'manual'
    updated_at = cfg_row[1].isoformat(timespec='seconds') if cfg_row and cfg_row[1] else None
    updated_by = cfg_row[2] if cfg_row else None

    return {
        'mode': mode,
        'updated_at': updated_at,
        'updated_by': updated_by,
        'rules': [_serialize_rule(row, preserve_datetime=preserve_datetime) for row in rule_rows],
    }


def update_automation_mode(conn, mode: str, actor: str | None = None) -> dict:
    """Switch global control mode between 'manual' and 'auto'."""
    if mode not in AUTOMATION_MODES:
        raise ValueError('模式仅支持 manual（手动）或 auto（自动）')
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO automation_config (id, mode, updated_at, updated_by)
            VALUES (1, %s, NOW(), %s)
            ON CONFLICT (id) DO UPDATE SET
                mode       = EXCLUDED.mode,
                updated_at = EXCLUDED.updated_at,
                updated_by = EXCLUDED.updated_by
            """,
            (mode, actor),
        )
    return fetch_automation_config(conn)


def save_automation_rules(conn, rules: list[dict], actor: str | None = None) -> dict:
    """Validate and update an existing set of automation rules atomically."""
    if not isinstance(rules, list) or not rules:
        raise ValueError('规则列表不能为空')
    if len(rules) > 30:
        raise ValueError('规则数量不能超过 30 条')

    validated = [validate_rule_payload(rule, require_id=True) for rule in rules]
    seen_ids: set[int] = set()
    for item in validated:
        if item['id'] in seen_ids:
            raise ValueError(f"存在重复的规则 id：{item['id']}")
        seen_ids.add(item['id'])

    with conn.cursor() as cur:
        for item in validated:
            cur.execute(
                """
                UPDATE automation_rules
                SET name = %s,
                    metric = %s,
                    device = %s,
                    direction = %s,
                    trigger_threshold = %s,
                    release_threshold = %s,
                    enabled = %s,
                    cooldown_seconds = %s,
                    last_triggered_at = CASE
                        WHEN metric <> %s OR device <> %s OR direction <> %s THEN NULL
                        ELSE last_triggered_at
                    END,
                    last_action_state = CASE
                        WHEN metric <> %s OR device <> %s OR direction <> %s THEN NULL
                        ELSE last_action_state
                    END,
                    updated_at = NOW(),
                    updated_by = %s
                WHERE id = %s
                """,
                (
                    item['name'],
                    item['metric'],
                    item['device'],
                    item['direction'],
                    item['trigger_threshold'],
                    item['release_threshold'],
                    item['enabled'],
                    item['cooldown_seconds'],
                    item['metric'],
                    item['device'],
                    item['direction'],
                    item['metric'],
                    item['device'],
                    item['direction'],
                    actor,
                    item['id'],
                ),
            )
            if cur.rowcount == 0:
                raise LookupError(f"规则不存在（id={item['id']}）")

    return fetch_automation_config(conn)


def create_automation_rule(conn, rule_data: dict, actor: str | None = None) -> dict:
    """Validate and insert a new custom automation rule."""
    item = validate_rule_payload(rule_data, require_id=False)
    rule_key = f"custom_{uuid.uuid4().hex[:12]}"
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) FROM automation_rules")
        count = cur.fetchone()[0]
        if count >= 30:
            raise ValueError('最多支持配置 30 条联动规则')
        cur.execute(
            """
            INSERT INTO automation_rules (
                rule_key, name, metric, device, direction,
                trigger_threshold, release_threshold, enabled,
                cooldown_seconds, updated_at, updated_by
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), %s)
            RETURNING id, rule_key, name, metric, device, direction,
                      trigger_threshold, release_threshold, enabled,
                      cooldown_seconds, last_triggered_at, last_action_state,
                      updated_at, updated_by
            """,
            (
                rule_key,
                item['name'],
                item['metric'],
                item['device'],
                item['direction'],
                item['trigger_threshold'],
                item['release_threshold'],
                item['enabled'],
                item['cooldown_seconds'],
                actor,
            ),
        )
        row = cur.fetchone()
    return _serialize_rule(row)


def delete_automation_rule(conn, rule_id: int) -> bool:
    """Delete an automation rule by id. Returns True if a row was deleted."""
    with conn.cursor() as cur:
        cur.execute("DELETE FROM automation_rules WHERE id = %s", (int(rule_id),))
        return cur.rowcount > 0


def mark_rules_triggered(
    conn,
    rule_ids: list[int],
    action_state: int,
    triggered_at: datetime,
) -> None:
    """Record the latest automatic trigger timestamp and action state for rules."""
    if not rule_ids:
        return
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE automation_rules
            SET last_triggered_at = %s,
                last_action_state = %s
            WHERE id = ANY(%s)
            """,
            (triggered_at, int(action_state), [int(rid) for rid in rule_ids]),
        )


def process_automation_for_reading(
    conn,
    reading: dict,
    now: datetime | None = None,
) -> list[dict]:
    """
    Evaluate threshold rules in auto mode and dispatch MQTT control commands.

    Uses both an in-process lock and PostgreSQL row locking (FOR UPDATE on
    automation_config) to prevent concurrent workers from double-dispatching.
    Reuses publish_device_command(), device_control_state/logs persistence,
    and SSE broadcast so hardware ACK closed-loop works identically to manual control.
    """
    eval_time = now or datetime.now()
    dispatched: list[dict] = []

    with _automation_lock:
        try:
            config = fetch_automation_config(conn, for_update=True, preserve_datetime=True)
            if config['mode'] != 'auto':
                conn.rollback()
                return []

            device_states = fetch_device_states(conn)
            actions = evaluate_automation(
                mode=config['mode'],
                rules=config['rules'],
                reading=reading,
                device_states=device_states,
                now=eval_time,
            )

            if not actions:
                conn.rollback()
                return []

            for action in actions:
                device = action['device']
                state = action['state']
                rule_name = action['rule_name']
                reason = action['reason']
                cmd_at = now or datetime.now()
                try:
                    publish_device_command(device, state)
                except Exception as exc:
                    log_error(
                        f"Automation failed to publish MQTT command for {device}={state}: {exc}"
                    )
                    record_monitoring_log_safe(
                        conn,
                        'error',
                        'automation',
                        f"自动联动指令发布失败：{device} -> {'开启' if state else '关闭'}（{rule_name}）",
                        source='auto-engine',
                        actor=rule_name,
                        details={'device': device, 'state': state, 'reason': reason, 'error': str(exc)},
                        commit=True,
                    )
                    continue

                try:
                    save_device_command(
                        conn,
                        device,
                        state,
                        actor=rule_name,
                        source='auto',
                        reason=reason,
                        commanded_at=cmd_at,
                    )
                    mark_rules_triggered(conn, action['rule_ids'], state, cmd_at)
                    record_monitoring_log_safe(
                        conn,
                        'info',
                        'automation',
                        f"自动联动触发：{device} -> {'开启' if state else '关闭'}（{reason}）",
                        source='auto-engine',
                        actor=rule_name,
                        details={'device': device, 'state': state, 'rule_ids': action['rule_ids'], 'reason': reason},
                    )
                    conn.commit()
                except Exception as exc:
                    try:
                        conn.rollback()
                    except Exception:
                        pass
                    log_warning(
                        f"Automation dispatched {device}={state} but failed to persist audit log: {exc}"
                    )

                event = {
                    'device': device,
                    'state': state,
                    'source': 'auto',
                    'source_label': SOURCE_LABELS['auto'],
                    'actor': rule_name,
                    'reason': reason,
                    'created_at': cmd_at.isoformat(timespec='seconds'),
                }
                broadcast_device_command(event)
                dispatched.append(event)
                log_info(
                    f"Automation command dispatched: device={device}, state={state}, "
                    f"rule={rule_name}, reason={reason}"
                )

            # Release FOR UPDATE lock cleanly if no action committed (e.g. MQTT failures)
            if not dispatched:
                try:
                    conn.rollback()
                except Exception:
                    pass
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise

    return dispatched
