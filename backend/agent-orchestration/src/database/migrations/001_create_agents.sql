-- Create agents table
CREATE TABLE IF NOT EXISTS agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    type VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'idle',
    tenant_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    capabilities JSONB NOT NULL DEFAULT '[]',
    configuration JSONB NOT NULL DEFAULT '{"aiProvider": "openai", "model": "gpt-4", "maxTokens": 4096, "temperature": 0.7, "systemPrompt": "", "tools": [], "preferences": {}, "limits": {"maxConcurrentTasks": 5, "maxTaskDuration": 300000, "maxMemoryUsage": 1073741824}}',
    metadata JSONB NOT NULL DEFAULT '{"version": "1.0.0", "description": "", "tags": [], "performance": {"tasksCompleted": 0, "averageTaskTime": 0, "successRate": 0}, "resources": {"cpuUsage": 0, "memoryUsage": 0, "diskUsage": 0}}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    last_heartbeat TIMESTAMP WITH TIME ZONE,
    current_task_id UUID
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_agents_tenant_id ON agents(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agents_owner_id ON agents(owner_id);
CREATE INDEX IF NOT EXISTS idx_agents_type ON agents(type);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(status);
CREATE INDEX IF NOT EXISTS idx_agents_created_at ON agents(created_at);
CREATE INDEX IF NOT EXISTS idx_agents_updated_at ON agents(updated_at);
CREATE INDEX IF NOT EXISTS idx_agents_last_heartbeat ON agents(last_heartbeat);
CREATE INDEX IF NOT EXISTS idx_agents_current_task_id ON agents(current_task_id);

-- Create composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_agents_tenant_status ON agents(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_agents_tenant_type ON agents(tenant_id, type);
CREATE INDEX IF NOT EXISTS idx_agents_tenant_owner ON agents(tenant_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_agents_name_tenant ON agents(name, tenant_id);

-- Create GIN indexes for JSONB columns
CREATE INDEX IF NOT EXISTS idx_agents_capabilities_gin ON agents USING GIN (capabilities);
CREATE INDEX IF NOT EXISTS idx_agents_configuration_gin ON agents USING GIN (configuration);
CREATE INDEX IF NOT EXISTS idx_agents_metadata_gin ON agents USING GIN (metadata);

-- Add constraints
ALTER TABLE agents ADD CONSTRAINT chk_agents_type 
    CHECK (type IN ('developer', 'tester', 'reviewer', 'architect', 'devops', 'analyst', 'designer', 'custom'));

ALTER TABLE agents ADD CONSTRAINT chk_agents_status 
    CHECK (status IN ('idle', 'busy', 'offline', 'error', 'maintenance'));

ALTER TABLE agents ADD CONSTRAINT chk_agents_name_length 
    CHECK (length(name) >= 1 AND length(name) <= 100);

-- Create unique constraint for name within tenant
CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_name_tenant_unique 
    ON agents(name, tenant_id);

-- Create updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_agents_updated_at 
    BEFORE UPDATE ON agents 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();