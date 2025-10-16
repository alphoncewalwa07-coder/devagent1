-- Create project_files table
CREATE TABLE IF NOT EXISTS project_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    path VARCHAR(260) NOT NULL,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(10) NOT NULL,
    content TEXT,
    size BIGINT NOT NULL DEFAULT 0,
    mime_type VARCHAR(100),
    encoding VARCHAR(20) DEFAULT 'utf8',
    permissions JSONB NOT NULL DEFAULT '{"read": true, "write": true, "execute": false, "owner": null}',
    metadata JSONB NOT NULL DEFAULT '{"checksum": "", "version": 1, "lastModifiedBy": null, "isGenerated": false, "isBinary": false, "tags": []}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_project_files_project_id ON project_files(project_id);
CREATE INDEX IF NOT EXISTS idx_project_files_path ON project_files(path);
CREATE INDEX IF NOT EXISTS idx_project_files_name ON project_files(name);
CREATE INDEX IF NOT EXISTS idx_project_files_type ON project_files(type);
CREATE INDEX IF NOT EXISTS idx_project_files_mime_type ON project_files(mime_type);
CREATE INDEX IF NOT EXISTS idx_project_files_size ON project_files(size);
CREATE INDEX IF NOT EXISTS idx_project_files_created_at ON project_files(created_at);
CREATE INDEX IF NOT EXISTS idx_project_files_updated_at ON project_files(updated_at);

-- Create composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_project_files_project_path ON project_files(project_id, path);
CREATE INDEX IF NOT EXISTS idx_project_files_project_type ON project_files(project_id, type);
CREATE INDEX IF NOT EXISTS idx_project_files_project_name ON project_files(project_id, name);

-- Create GIN indexes for JSONB columns
CREATE INDEX IF NOT EXISTS idx_project_files_permissions_gin ON project_files USING GIN (permissions);
CREATE INDEX IF NOT EXISTS idx_project_files_metadata_gin ON project_files USING GIN (metadata);

-- Create full-text search index for content
CREATE INDEX IF NOT EXISTS idx_project_files_content_fts ON project_files USING GIN (to_tsvector('english', content));

-- Add constraints
ALTER TABLE project_files ADD CONSTRAINT chk_project_files_type 
    CHECK (type IN ('file', 'directory'));

ALTER TABLE project_files ADD CONSTRAINT chk_project_files_path_length 
    CHECK (length(path) >= 1 AND length(path) <= 260);

ALTER TABLE project_files ADD CONSTRAINT chk_project_files_name_length 
    CHECK (length(name) >= 1 AND length(name) <= 255);

ALTER TABLE project_files ADD CONSTRAINT chk_project_files_size 
    CHECK (size >= 0);

-- Create unique constraint for path within project
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_files_project_path_unique 
    ON project_files(project_id, path);

-- Create updated_at trigger for project_files
CREATE TRIGGER update_project_files_updated_at 
    BEFORE UPDATE ON project_files 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();

-- Create function to update project metadata when files change
CREATE OR REPLACE FUNCTION update_project_metadata()
RETURNS TRIGGER AS $$
BEGIN
    -- Update project metadata with file count and total size
    UPDATE projects 
    SET metadata = jsonb_set(
        jsonb_set(
            jsonb_set(
                metadata,
                '{fileCount}',
                (SELECT COUNT(*)::text::jsonb FROM project_files WHERE project_id = COALESCE(NEW.project_id, OLD.project_id) AND type = 'file')
            ),
            '{totalSize}',
            (SELECT COALESCE(SUM(size), 0)::text::jsonb FROM project_files WHERE project_id = COALESCE(NEW.project_id, OLD.project_id))
        ),
        '{lastActivity}',
        to_jsonb(NOW()::text)
    ),
    updated_at = NOW()
    WHERE id = COALESCE(NEW.project_id, OLD.project_id);
    
    RETURN COALESCE(NEW, OLD);
END;
$$ language 'plpgsql';

-- Create triggers to update project metadata
CREATE TRIGGER update_project_metadata_on_file_insert
    AFTER INSERT ON project_files
    FOR EACH ROW
    EXECUTE FUNCTION update_project_metadata();

CREATE TRIGGER update_project_metadata_on_file_update
    AFTER UPDATE ON project_files
    FOR EACH ROW
    EXECUTE FUNCTION update_project_metadata();

CREATE TRIGGER update_project_metadata_on_file_delete
    AFTER DELETE ON project_files
    FOR EACH ROW
    EXECUTE FUNCTION update_project_metadata();