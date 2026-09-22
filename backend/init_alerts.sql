-- Additive and idempotent. Run before deploying the alert-enabled app.
CREATE TABLE IF NOT EXISTS environmental_alert_rules (
    metric TEXT PRIMARY KEY CHECK (metric IN ('temp','air_humi','soil_humi','light','ph','co2')),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    trigger_seconds INTEGER NOT NULL DEFAULT 60 CHECK (trigger_seconds BETWEEN 1 AND 86400),
    recovery_seconds INTEGER NOT NULL DEFAULT 30 CHECK (recovery_seconds BETWEEN 1 AND 86400),
    version INTEGER NOT NULL DEFAULT 1,
    state JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ,
    updated_by TEXT,
    updated_by_id INTEGER
);
INSERT INTO environmental_alert_rules (metric)
VALUES ('temp'), ('air_humi'), ('soil_humi'), ('light'), ('ph'), ('co2')
ON CONFLICT (metric) DO NOTHING;

CREATE TABLE IF NOT EXISTS environmental_alerts (
    id BIGSERIAL PRIMARY KEY,
    metric TEXT NOT NULL REFERENCES environmental_alert_rules(metric),
    direction TEXT NOT NULL CHECK (direction IN ('low','high')),
    level TEXT NOT NULL CHECK (level IN ('warning','critical')),
    status TEXT NOT NULL CHECK (status IN ('active','recovered')),
    started_at TIMESTAMPTZ NOT NULL,
    acknowledged_at TIMESTAMPTZ,
    payload JSONB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS environmental_alerts_active_direction
ON environmental_alerts (metric, direction) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS environmental_alerts_history
ON environmental_alerts (started_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS environmental_alerts_pending
ON environmental_alerts (id) WHERE acknowledged_at IS NULL;

CREATE TABLE IF NOT EXISTS environmental_alert_rule_changes (
    id BIGSERIAL PRIMARY KEY,
    metric TEXT NOT NULL REFERENCES environmental_alert_rules(metric),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_id INTEGER NOT NULL,
    actor TEXT NOT NULL,
    previous_config JSONB NOT NULL,
    next_config JSONB NOT NULL
);
