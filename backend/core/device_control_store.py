"""PostgreSQL persistence for device control states and command/ACK audit logs."""
from datetime import datetime

SOURCE_LABELS = {
    'manual': '人工下发',
    'auto': '自动联动',
    'hardware': '硬件回执',
}
VALID_LOG_SOURCES = frozenset(SOURCE_LABELS.keys())


def _truncate_actor(actor: str | None, limit: int = 64) -> str | None:
    if actor is None or len(actor) <= limit:
        return actor
    return f'{actor[:limit - 3]}...'


def save_device_command(
    conn,
    device: str,
    state: int,
    actor: str | None = None,
    source: str = 'manual',
    reason: str | None = None,
    commanded_at: datetime | None = None,
) -> None:
    """Upsert latest command metadata and append a command audit row."""
    safe_source = source if source in ('manual', 'auto') else 'manual'
    safe_actor = _truncate_actor(actor)
    cmd_ts = commanded_at or datetime.now()
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO device_control_state (
                device, last_cmd_state, last_cmd_at, last_cmd_actor,
                last_cmd_source, last_cmd_reason, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, NOW())
            ON CONFLICT (device) DO UPDATE SET
                last_cmd_state  = EXCLUDED.last_cmd_state,
                last_cmd_at     = EXCLUDED.last_cmd_at,
                last_cmd_actor  = EXCLUDED.last_cmd_actor,
                last_cmd_source = EXCLUDED.last_cmd_source,
                last_cmd_reason = EXCLUDED.last_cmd_reason,
                updated_at      = EXCLUDED.updated_at
            """,
            (device, int(state), cmd_ts, safe_actor, safe_source, reason),
        )
        cur.execute(
            """
            INSERT INTO device_control_logs (created_at, device, event_type, state, ok, actor, source, reason)
            VALUES (%s, %s, 'command', %s, NULL, %s, %s, %s)
            """,
            (cmd_ts, device, int(state), safe_actor, safe_source, reason),
        )


def save_device_ack(
    conn,
    device: str,
    state: int,
    ok: bool,
    received_at: datetime | str | None = None,
) -> None:
    """Upsert latest hardware ACK state and append an ACK audit row."""
    if isinstance(received_at, datetime):
        ack_ts = received_at
    elif isinstance(received_at, str) and received_at:
        ack_ts = datetime.fromisoformat(received_at)
    else:
        ack_ts = datetime.now()
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO device_control_state (
                device, ack_state, ack_ok, ack_at, updated_at
            )
            VALUES (%s, %s, %s, %s, NOW())
            ON CONFLICT (device) DO UPDATE SET
                ack_state  = EXCLUDED.ack_state,
                ack_ok     = EXCLUDED.ack_ok,
                ack_at     = EXCLUDED.ack_at,
                updated_at = EXCLUDED.updated_at
            """,
            (device, int(state), bool(ok), ack_ts),
        )
        cur.execute(
            """
            INSERT INTO device_control_logs (created_at, device, event_type, state, ok, actor, source, reason)
            VALUES (%s, %s, 'ack', %s, %s, 'hardware', 'hardware', NULL)
            """,
            (ack_ts, device, int(state), bool(ok)),
        )


def fetch_device_acks(conn) -> dict[str, dict]:
    """Load persisted hardware ACK states for all devices."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT device, ack_state, ack_ok, ack_at
            FROM device_control_state
            WHERE ack_state IS NOT NULL AND ack_ok IS NOT NULL
            """
        )
        rows = cur.fetchall()

    result: dict[str, dict] = {}
    for device, ack_state, ack_ok, ack_at in rows:
        result[device] = {
            'device': device,
            'state': int(ack_state),
            'ok': bool(ack_ok),
            'received_at': ack_at.isoformat(timespec='seconds') if ack_at else None,
        }
    return result


def fetch_device_states(conn) -> dict[str, dict]:
    """Load complete persisted control + ACK state rows for automation evaluation."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT device, last_cmd_state, last_cmd_at, last_cmd_actor,
                   last_cmd_source, last_cmd_reason, ack_state, ack_ok, ack_at
            FROM device_control_state
            """
        )
        rows = cur.fetchall()

    result: dict[str, dict] = {}
    for row in rows:
        result[row[0]] = {
            'device': row[0],
            'last_cmd_state': int(row[1]) if row[1] is not None else None,
            'last_cmd_at': row[2],
            'last_cmd_actor': row[3],
            'last_cmd_source': row[4],
            'last_cmd_reason': row[5],
            'ack_state': int(row[6]) if row[6] is not None else None,
            'ack_ok': bool(row[7]) if row[7] is not None else None,
            'ack_at': row[8],
        }
    return result


def fetch_device_control_logs(
    conn,
    device: str | None = None,
    limit: int = 50,
    source: str | None = None,
) -> list[dict]:
    """Return recent device command & ACK audit rows ordered newest first."""
    safe_limit = max(1, min(int(limit), 200))
    conditions: list[str] = []
    params: list = []
    if device:
        conditions.append("device = %s")
        params.append(device)
    if source:
        conditions.append("source = %s")
        params.append(source)

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.append(safe_limit)

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT id, created_at, device, event_type, state, ok, actor, source, reason
            FROM device_control_logs
            {where_clause}
            ORDER BY created_at DESC, id DESC
            LIMIT %s
            """,
            tuple(params),
        )
        rows = cur.fetchall()

    items: list[dict] = []
    for row in rows:
        event_type = row[3]
        raw_source = row[7] if len(row) > 7 and row[7] else ('hardware' if event_type == 'ack' else 'manual')
        if event_type == 'ack':
            raw_source = 'hardware'
        reason = row[8] if len(row) > 8 else None
        items.append({
            'id': int(row[0]),
            'created_at': row[1].isoformat(timespec='seconds') if row[1] else None,
            'device': row[2],
            'event_type': event_type,
            'state': int(row[4]),
            'ok': row[5],
            'actor': row[6],
            'source': raw_source,
            'source_label': SOURCE_LABELS.get(raw_source, raw_source),
            'reason': reason,
        })
    return items
