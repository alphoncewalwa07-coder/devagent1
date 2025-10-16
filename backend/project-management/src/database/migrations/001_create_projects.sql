-- Create projects table
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    description TEXT,
    tenant_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    template VARCHAR(50) NOT NULL DEFAULT 'blank',
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    visibility VARCHAR(20) NOT NULL DEFAULT 'private',
    settings JSONB NOT NULL DEFAULT '{"language": "javascript", "features": [], "environment": {}, "dependencies": {}, "devDependencies": {}}',
    metadata JSONB NOT NULL DEFAULT '{"fileCount": 0, "totalSize": 0, "lastActivity": null, "collaborators": [], "tags": [], "version": "1.0.0"}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_projects_tenant_id ON projects(tenant_id);
CREATE INDEX IF NOT EXISTS idx_projects_owner_id ON projects(owner_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_projects_visibility ON projects(visibility);
CREATE INDEX IF NOT EXISTS idx_projects_template ON projects(template);
CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects(created_at);
CREATE INDEX IF NOT EXISTS idx_projects_updated_at ON projects(updated_at);

-- Create composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_projects_tenant_status ON projects(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_tenant_owner ON projects(tenant_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_projects_name_tenant ON projects(name, tenant_id);

-- Create GIN indexes for JSONB columns
CREATE INDEX IF NOT EXISTS idx_projects_settings_gin ON projects USING GIN (settings);
CREATE INDEX IF NOT EXISTS idx_projects_metadata_gin ON projects USING GIN (metadata);

-- Add constraints
ALTER TABLE projects ADD CONSTRAINT chk_projects_status 
    CHECK (status IN ('active', 'archived', 'deleted'));

ALTER TABLE projects ADD CONSTRAINT chk_projects_visibility 
    CHECK (visibility IN ('private', 'team', 'public'));

ALTER TABLE projects ADD CONSTRAINT chk_projects_name_length 
    CHECK (length(name) >= 1 AND length(name) <= 100);

-- Create unique constraint for name within tenant (excluding deleted projects)
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_name_tenant_unique 
    ON projects(name, tenant_id) 
    WHERE status != 'deleted';

-- Create updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_projects_updated_at 
    BEFORE UPDATE ON projects 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();