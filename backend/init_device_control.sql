-- 增量幂等建表：设备控制持久化状态、控制/回执审计日志与智能阈值联动规则
-- 执行方式：python backend/init_device_control.py

CREATE TABLE IF NOT EXISTS device_control_state (
    device VARCHAR(32) PRIMARY KEY,
    last_cmd_state SMALLINT,
    last_cmd_at TIMESTAMP,
    last_cmd_actor VARCHAR(64),
    last_cmd_source VARCHAR(16),
    last_cmd_reason TEXT,
    ack_state SMALLINT,
    ack_ok BOOLEAN,
    ack_at TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE device_control_state
    ADD COLUMN IF NOT EXISTS last_cmd_source VARCHAR(16);

ALTER TABLE device_control_state
    ADD COLUMN IF NOT EXISTS last_cmd_reason TEXT;

CREATE TABLE IF NOT EXISTS device_control_logs (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    device VARCHAR(32) NOT NULL,
    event_type VARCHAR(16) NOT NULL,
    state SMALLINT NOT NULL,
    ok BOOLEAN,
    actor VARCHAR(64),
    source VARCHAR(16) NOT NULL DEFAULT 'manual',
    reason TEXT
);

ALTER TABLE device_control_logs
    ADD COLUMN IF NOT EXISTS source VARCHAR(16) NOT NULL DEFAULT 'manual';

ALTER TABLE device_control_logs
    ADD COLUMN IF NOT EXISTS reason TEXT;

UPDATE device_control_logs
SET source = 'hardware'
WHERE event_type = 'ack' AND source = 'manual';

CREATE INDEX IF NOT EXISTS idx_device_control_logs_created_at
    ON device_control_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_control_logs_device_time
    ON device_control_logs (device, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_control_logs_source_time
    ON device_control_logs (source, created_at DESC);

CREATE TABLE IF NOT EXISTS automation_config (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    mode VARCHAR(16) NOT NULL DEFAULT 'manual' CHECK (mode IN ('manual', 'auto')),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(64)
);

INSERT INTO automation_config (id, mode)
VALUES (1, 'manual')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS automation_rules (
    id SERIAL PRIMARY KEY,
    rule_key VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(64) NOT NULL,
    metric VARCHAR(32) NOT NULL,
    device VARCHAR(32) NOT NULL,
    direction VARCHAR(16) NOT NULL CHECK (direction IN ('below', 'above')),
    trigger_threshold DOUBLE PRECISION NOT NULL,
    release_threshold DOUBLE PRECISION NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    cooldown_seconds INTEGER NOT NULL DEFAULT 15 CHECK (cooldown_seconds >= 0 AND cooldown_seconds <= 3600),
    last_triggered_at TIMESTAMP,
    last_action_state SMALLINT,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(64)
);

INSERT INTO automation_rules (
    rule_key, name, metric, device, direction, trigger_threshold, release_threshold, enabled, cooldown_seconds
)
VALUES
    ('soil_pump',  '低湿自动灌溉', 'soil_humi', 'pump',  'below', 30.0,  50.0,  TRUE, 15),
    ('temp_fan',   '高温自动通风', 'temp',      'fan',   'above', 32.0,  28.0,  TRUE, 15),
    ('light_lamp', '弱光自动补光', 'light',     'light', 'below', 200.0, 500.0, TRUE, 15)
ON CONFLICT (rule_key) DO NOTHING;

ALTER TABLE sensor_data
    ADD COLUMN IF NOT EXISTS health_mask SMALLINT;
