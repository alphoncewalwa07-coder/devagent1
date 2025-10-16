-- Create tasks table
CREATE TABLE IF NOT EXISTS tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    type VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    priority VARCHAR(10) NOT NULL DEFAULT 'medium',
    tenant_id UUID NOT NULL,
    project_id UUID,
    assigned_agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
    created_by UUID NOT NULL,
    assigned_by UUID,
    input JSONB NOT NULL,
    output JSONB,
    metadata JSONB NOT NULL DEFAULT '{"version": "1.0.0", "tags": [], "dependencies": [], "retryCount": 0, "maxRetries": 3, "childTaskIds": []}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    due_date TIMESTAMP WITH TIME ZONE
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_id ON tasks(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_agent_id ON tasks(assigned_agent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_by ON tasks(created_by);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_by ON tasks(assigned_by);
CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority);
CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_updated_at ON tasks(updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_started_at ON tasks(started_at);
CREATE INDEX IF NOT EXISTS idx_tasks_completed_at ON tasks(completed_at);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);

-- Create composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_status ON tasks(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_type ON tasks(tenant_id, type);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_priority ON tasks(tenant_id, priority);
CREATE INDEX IF NOT EXISTS idx_tasks_agent_status ON tasks(assigned_agent_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_status_priority ON tasks(status, priority);

-- Create GIN indexes for JSONB columns
CREATE INDEX IF NOT EXISTS idx_tasks_input_gin ON tasks USING GIN (input);
CREATE INDEX IF NOT EXISTS idx_tasks_output_gin ON tasks USING GIN (output);
CREATE INDEX IF NOT EXISTS idx_tasks_metadata_gin ON tasks USING GIN (metadata);

-- Create full-text search index for title and description
CREATE INDEX IF NOT EXISTS idx_tasks_search_fts ON tasks USING GIN (to_tsvector('english', title || ' ' || description));

-- Add constraints
ALTER TABLE tasks ADD CONSTRAINT chk_tasks_type 
    CHECK (type IN ('code_generation', 'code_review', 'testing', 'debugging', 'refactoring', 'documentation', 'deployment', 'analysis', 'design', 'custom'));

ALTER TABLE tasks ADD CONSTRAINT chk_tasks_status 
    CHECK (status IN ('pending', 'queued', 'assigned', 'in_progress', 'completed', 'failed', 'cancelled', 'timeout'));

ALTER TABLE tasks ADD CONSTRAINT chk_tasks_priority 
    CHECK (priority IN ('low', 'medium', 'high', 'urgent'));

ALTER TABLE tasks ADD CONSTRAINT chk_tasks_title_length 
    CHECK (length(title) >= 1 AND length(title) <= 200);

ALTER TABLE tasks ADD CONSTRAINT chk_tasks_description_length 
    CHECK (length(description) >= 1 AND length(description) <= 10000);

-- Create updated_at trigger for tasks
CREATE TRIGGER update_tasks_updated_at 
    BEFORE UPDATE ON tasks 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();

-- Create function to update agent performance when tasks complete
CREATE OR REPLACE FUNCTION update_agent_performance_on_task_completion()
RETURNS TRIGGER AS $$
BEGIN
    -- Only update performance when task status changes to completed or failed
    IF NEW.status IN ('completed', 'failed') AND OLD.status != NEW.status THEN
        -- Update agent performance metrics
        UPDATE agents 
        SET metadata = jsonb_set(
            jsonb_set(
                jsonb_set(
                    metadata,
                    '{performance,tasksCompleted}',
                    ((metadata->'performance'->>'tasksCompleted')::int + 1)::text::jsonb
                ),
                '{performance,lastTaskCompletedAt}',
                to_jsonb(NOW()::text)
            ),
            '{performance,successRate}',
            CASE 
                WHEN NEW.status = 'completed' THEN
                    (((metadata->'performance'->>'successRate')::float * (metadata->'performance'->>'tasksCompleted')::int + 100) / ((metadata->'performance'->>'tasksCompleted')::int + 1))::text::jsonb
                ELSE
                    (((metadata->'performance'->>'successRate')::float * (metadata->'performance'->>'tasksCompleted')::int) / ((metadata->'performance'->>'tasksCompleted')::int + 1))::text::jsonb
            END
        ),
        updated_at = NOW()
        WHERE id = NEW.assigned_agent_id;
    END IF;
    
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Create trigger to update agent performance
CREATE TRIGGER update_agent_performance_on_task_completion
    AFTER UPDATE ON tasks
    FOR EACH ROW
    WHEN (NEW.assigned_agent_id IS NOT NULL)
    EXECUTE FUNCTION update_agent_performance_on_task_completion();