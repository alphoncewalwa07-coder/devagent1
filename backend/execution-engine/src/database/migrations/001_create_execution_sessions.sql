-- Create execution_sessions table
CREATE TABLE IF NOT EXISTS execution_sessions (
    id VARCHAR(255) PRIMARY KEY,
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL,
    project_id UUID,
    task_id UUID,
    agent_id UUID,
    language VARCHAR(50) NOT NULL,
    environment VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    container_id VARCHAR(255),
    container_image VARCHAR(255) NOT NULL,
    workspace_id VARCHAR(255) NOT NULL,
    configuration JSONB NOT NULL DEFAULT '{}',
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    last_activity_at TIMESTAMP WITH TIME ZONE
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_execution_sessions_tenant_id ON execution_sessions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_user_id ON execution_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_project_id ON execution_sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_task_id ON execution_sessions(task_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_agent_id ON execution_sessions(agent_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_language ON execution_sessions(language);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_environment ON execution_sessions(environment);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_status ON execution_sessions(status);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_container_id ON execution_sessions(container_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_workspace_id ON execution_sessions(workspace_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_created_at ON execution_sessions(created_at);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_updated_at ON execution_sessions(updated_at);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_started_at ON execution_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_completed_at ON execution_sessions(completed_at);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_last_activity_at ON execution_sessions(last_activity_at);

-- Create composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_execution_sessions_tenant_status ON execution_sessions(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_tenant_language ON execution_sessions(tenant_id, language);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_tenant_user ON execution_sessions(tenant_id, user_id);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_status_created ON execution_sessions(status, created_at);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_user_status ON execution_sessions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_project_status ON execution_sessions(project_id, status);

-- Create GIN indexes for JSONB columns
CREATE INDEX IF NOT EXISTS idx_execution_sessions_configuration_gin ON execution_sessions USING GIN (configuration);
CREATE INDEX IF NOT EXISTS idx_execution_sessions_metadata_gin ON execution_sessions USING GIN (metadata);

-- Add constraints
ALTER TABLE execution_sessions ADD CONSTRAINT chk_execution_sessions_status 
    CHECK (status IN ('pending', 'initializing', 'running', 'completed', 'failed', 'timeout', 'cancelled', 'cleanup'));

ALTER TABLE execution_sessions ADD CONSTRAINT chk_execution_sessions_language 
    CHECK (language IN ('javascript', 'typescript', 'python', 'java', 'go', 'rust', 'cpp', 'c', 'csharp', 'php', 'ruby', 'shell', 'bash'));

ALTER TABLE execution_sessions ADD CONSTRAINT chk_execution_sessions_id_format 
    CHECK (id ~ '^exec_[0-9]+_[a-z0-9]+$');

ALTER TABLE execution_sessions ADD CONSTRAINT chk_execution_sessions_workspace_id_format 
    CHECK (workspace_id ~ '^ws_[0-9]+_[a-z0-9]+$');

-- Create updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_execution_sessions_updated_at 
    BEFORE UPDATE ON execution_sessions 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();

-- Create function to automatically update last_activity_at when status changes to running
CREATE OR REPLACE FUNCTION update_last_activity_on_status_change()
RETURNS TRIGGER AS $$
BEGIN
    -- Update last_activity_at when status changes to running or when metadata changes
    IF NEW.status = 'running' AND OLD.status != 'running' THEN
        NEW.last_activity_at = NOW();
    ELSIF NEW.metadata != OLD.metadata AND NEW.status = 'running' THEN
        NEW.last_activity_at = NOW();
    END IF;
    
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_execution_sessions_last_activity
    BEFORE UPDATE ON execution_sessions
    FOR EACH ROW
    EXECUTE FUNCTION update_last_activity_on_status_change();

-- Create function to clean up old sessions
CREATE OR REPLACE FUNCTION cleanup_old_execution_sessions()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    -- Delete sessions older than 7 days that are completed, failed, or cancelled
    DELETE FROM execution_sessions 
    WHERE status IN ('completed', 'failed', 'cancelled', 'timeout')
    AND completed_at < NOW() - INTERVAL '7 days';
    
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    
    -- Log cleanup activity
    INSERT INTO execution_session_cleanup_log (cleaned_at, sessions_deleted)
    VALUES (NOW(), deleted_count);
    
    RETURN deleted_count;
END;
$$ language 'plpgsql';

-- Create cleanup log table
CREATE TABLE IF NOT EXISTS execution_session_cleanup_log (
    id SERIAL PRIMARY KEY,
    cleaned_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    sessions_deleted INTEGER NOT NULL DEFAULT 0
);

-- Create index on cleanup log
CREATE INDEX IF NOT EXISTS idx_execution_session_cleanup_log_cleaned_at 
    ON execution_session_cleanup_log(cleaned_at);

-- Create view for active sessions
CREATE OR REPLACE VIEW active_execution_sessions AS
SELECT 
    id,
    tenant_id,
    user_id,
    project_id,
    task_id,
    agent_id,
    language,
    environment,
    status,
    container_id,
    workspace_id,
    created_at,
    started_at,
    last_activity_at,
    EXTRACT(EPOCH FROM (NOW() - created_at)) * 1000 AS age_ms,
    CASE 
        WHEN started_at IS NOT NULL THEN EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000
        ELSE NULL 
    END AS runtime_ms,
    configuration->'memory' AS memory_limit,
    configuration->'cpus' AS cpu_limit,
    configuration->'timeout' AS timeout_limit,
    metadata->'resources'->>'memoryUsage' AS current_memory_usage,
    metadata->'resources'->>'cpuUsage' AS current_cpu_usage
FROM execution_sessions 
WHERE status IN ('pending', 'initializing', 'running');

-- Create view for session statistics
CREATE OR REPLACE VIEW execution_session_stats AS
SELECT 
    tenant_id,
    COUNT(*) AS total_sessions,
    COUNT(CASE WHEN status = 'running' THEN 1 END) AS running_sessions,
    COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending_sessions,
    COUNT(CASE WHEN status = 'initializing' THEN 1 END) AS initializing_sessions,
    COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completed_sessions,
    COUNT(CASE WHEN status = 'failed' THEN 1 END) AS failed_sessions,
    COUNT(CASE WHEN status = 'timeout' THEN 1 END) AS timeout_sessions,
    COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled_sessions,
    COUNT(CASE WHEN created_at >= NOW() - INTERVAL '1 hour' THEN 1 END) AS sessions_last_hour,
    COUNT(CASE WHEN created_at >= NOW() - INTERVAL '24 hours' THEN 1 END) AS sessions_last_24h,
    AVG(CASE 
        WHEN status = 'completed' AND started_at IS NOT NULL AND completed_at IS NOT NULL 
        THEN EXTRACT(EPOCH FROM (completed_at - started_at)) * 1000 
    END) AS avg_execution_time_ms,
    MAX(CASE 
        WHEN status = 'completed' AND started_at IS NOT NULL AND completed_at IS NOT NULL 
        THEN EXTRACT(EPOCH FROM (completed_at - started_at)) * 1000 
    END) AS max_execution_time_ms,
    MIN(CASE 
        WHEN status = 'completed' AND started_at IS NOT NULL AND completed_at IS NOT NULL 
        THEN EXTRACT(EPOCH FROM (completed_at - started_at)) * 1000 
    END) AS min_execution_time_ms
FROM execution_sessions 
GROUP BY tenant_id;

-- Grant permissions (adjust as needed for your setup)
-- GRANT SELECT, INSERT, UPDATE, DELETE ON execution_sessions TO execution_engine_service;
-- GRANT SELECT ON active_execution_sessions TO execution_engine_service;
-- GRANT SELECT ON execution_session_stats TO execution_engine_service;
-- GRANT SELECT, INSERT ON execution_session_cleanup_log TO execution_engine_service;
-- GRANT USAGE, SELECT ON SEQUENCE execution_session_cleanup_log_id_seq TO execution_engine_service;