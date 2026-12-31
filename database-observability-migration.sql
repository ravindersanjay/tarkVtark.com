CREATE TABLE IF NOT EXISTS observability_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    correlation_id VARCHAR(36) NOT NULL,
    method VARCHAR(10) NOT NULL,
    path VARCHAR(500) NOT NULL,
    status_code INTEGER NOT NULL,
    duration_ms BIGINT NOT NULL,
    severity VARCHAR(20) NOT NULL,
    category VARCHAR(40) NOT NULL,
    actor VARCHAR(100),
    client_ip VARCHAR(64),
    user_agent VARCHAR(255),
    error_summary VARCHAR(500),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_observability_created_at ON observability_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_observability_correlation ON observability_events(correlation_id);
CREATE INDEX IF NOT EXISTS idx_observability_severity ON observability_events(severity);
CREATE INDEX IF NOT EXISTS idx_observability_category ON observability_events(category);
