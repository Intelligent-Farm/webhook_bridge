-- 增量幂等建表：设备控制持久化状态与控制/回执审计日志
-- 执行方式：python backend/init_device_control.py

CREATE TABLE IF NOT EXISTS device_control_state (
    device VARCHAR(32) PRIMARY KEY,
    last_cmd_state SMALLINT,
    last_cmd_at TIMESTAMP,
    last_cmd_actor VARCHAR(64),
    ack_state SMALLINT,
    ack_ok BOOLEAN,
    ack_at TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS device_control_logs (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    device VARCHAR(32) NOT NULL,
    event_type VARCHAR(16) NOT NULL,
    state SMALLINT NOT NULL,
    ok BOOLEAN,
    actor VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_device_control_logs_created_at
    ON device_control_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_control_logs_device_time
    ON device_control_logs (device, created_at DESC);
