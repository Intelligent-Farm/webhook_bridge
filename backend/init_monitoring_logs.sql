-- 监测日志中心持久化表（支持全链路事件记录、按等级/模块/时间范围/关键词检索与导出）
CREATE TABLE IF NOT EXISTS monitoring_logs (
    id          BIGSERIAL PRIMARY KEY,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    level       VARCHAR(16) NOT NULL,
    category    VARCHAR(24) NOT NULL,
    source      VARCHAR(48) NOT NULL DEFAULT 'backend',
    actor       VARCHAR(64),
    message     TEXT NOT NULL,
    details     JSONB
);

CREATE INDEX IF NOT EXISTS idx_monitoring_logs_created_at
    ON monitoring_logs (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_monitoring_logs_level_time
    ON monitoring_logs (level, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_monitoring_logs_category_time
    ON monitoring_logs (category, created_at DESC);
