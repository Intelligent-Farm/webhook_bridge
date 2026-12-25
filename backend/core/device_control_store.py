"""PostgreSQL persistence for device control states and command/ACK audit logs."""
from datetime import datetime


def save_device_command(conn, device: str, state: int, actor: str | None = None) -> None:
    """Upsert latest command metadata and append a command audit row."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO device_control_state (
                device, last_cmd_state, last_cmd_at, last_cmd_actor, updated_at
            )
            VALUES (%s, %s, NOW(), %s, NOW())
            ON CONFLICT (device) DO UPDATE SET
                last_cmd_state = EXCLUDED.last_cmd_state,
                last_cmd_at    = EXCLUDED.last_cmd_at,
                last_cmd_actor = EXCLUDED.last_cmd_actor,
                updated_at     = EXCLUDED.updated_at
            """,
            (device, int(state), actor),
        )
        cur.execute(
            """
            INSERT INTO device_control_logs (device, event_type, state, ok, actor)
            VALUES (%s, 'command', %s, NULL, %s)
            """,
            (device, int(state), actor),
        )


def save_device_ack(conn, device: str, state: int, ok: bool, received_at: str | None = None) -> None:
    """Upsert latest hardware ACK state and append an ACK audit row."""
    ack_ts = datetime.fromisoformat(received_at) if received_at else datetime.now()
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
            INSERT INTO device_control_logs (created_at, device, event_type, state, ok, actor)
            VALUES (%s, %s, 'ack', %s, %s, 'hardware')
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


def fetch_device_control_logs(conn, device: str | None = None, limit: int = 50) -> list[dict]:
    """Return recent device command & ACK audit rows ordered newest first."""
    safe_limit = max(1, min(int(limit), 200))
    with conn.cursor() as cur:
        if device:
            cur.execute(
                """
                SELECT id, created_at, device, event_type, state, ok, actor
                FROM device_control_logs
                WHERE device = %s
                ORDER BY created_at DESC, id DESC
                LIMIT %s
                """,
                (device, safe_limit),
            )
        else:
            cur.execute(
                """
                SELECT id, created_at, device, event_type, state, ok, actor
                FROM device_control_logs
                ORDER BY created_at DESC, id DESC
                LIMIT %s
                """,
                (safe_limit,),
            )
        rows = cur.fetchall()

    return [
        {
            'id': int(row[0]),
            'created_at': row[1].isoformat(timespec='seconds') if row[1] else None,
            'device': row[2],
            'event_type': row[3],
            'state': int(row[4]),
            'ok': row[5],
            'actor': row[6],
        }
        for row in rows
    ]
