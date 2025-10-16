import { DatabaseConnection } from '@devagent/shared';

export interface Project {
  id: string;
  name: string;
  description?: string;
  tenantId: string;
  ownerId: string;
  template: string;
  status: 'active' | 'archived' | 'deleted';
  visibility: 'private' | 'team' | 'public';
  settings: ProjectSettings;
  metadata: ProjectMetadata;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectSettings {
  language: string;
  framework?: string;
  buildTool?: string;
  packageManager?: string;
  nodeVersion?: string;
  pythonVersion?: string;
  javaVersion?: string;
  features: string[];
  environment: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

export interface ProjectMetadata {
  fileCount: number;
  totalSize: number;
  lastActivity: Date;
  collaborators: string[];
  tags: string[];
  version: string;
  gitRepository?: string;
  deploymentUrl?: string;
}

export interface CreateProjectData {
  name: string;
  description?: string;
  tenantId: string;
  ownerId: string;
  template?: string;
  visibility?: 'private' | 'team' | 'public';
  settings?: Partial<ProjectSettings>;
  metadata?: Partial<ProjectMetadata>;
}

export interface UpdateProjectData {
  name?: string;
  description?: string;
  status?: 'active' | 'archived' | 'deleted';
  visibility?: 'private' | 'team' | 'public';
  settings?: Partial<ProjectSettings>;
  metadata?: Partial<ProjectMetadata>;
}

export interface ProjectListResult {
  projects: Project[];
  total: number;
}

export class ProjectRepository {
  private db: DatabaseConnection;

  constructor(database: DatabaseConnection) {
    this.db = database;
  }

  async create(data: CreateProjectData): Promise<Project> {
    const defaultSettings: ProjectSettings = {
      language: 'javascript',
      features: [],
      environment: {},
      dependencies: {},
      devDependencies: {}
    };

    const defaultMetadata: ProjectMetadata = {
      fileCount: 0,
      totalSize: 0,
      lastActivity: new Date(),
      collaborators: [data.ownerId],
      tags: [],
      version: '1.0.0'
    };

    const query = `
      INSERT INTO projects (
        name, description, tenant_id, owner_id, template, visibility,
        settings, metadata, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `;

    const values = [
      data.name,
      data.description || null,
      data.tenantId,
      data.ownerId,
      data.template || 'blank',
      data.visibility || 'private',
      JSON.stringify({ ...defaultSettings, ...data.settings }),
      JSON.stringify({ ...defaultMetadata, ...data.metadata }),
      'active'
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToProject(result.rows[0]);
  }

  async findById(id: string): Promise<Project | null> {
    const query = 'SELECT * FROM projects WHERE id = $1 AND status != $2';
    const result = await this.db.query(query, [id, 'deleted']);
    
    return result.rows.length > 0 ? this.mapRowToProject(result.rows[0]) : null;
  }

  async findByTenant(
    tenantId: string,
    page: number = 1,
    limit: number = 10,
    filters?: {
      status?: string;
      visibility?: string;
      ownerId?: string;
      search?: string;
      tags?: string[];
    }
  ): Promise<ProjectListResult> {
    const offset = (page - 1) * limit;
    let whereClause = 'WHERE tenant_id = $1 AND status != $2';
    let values: any[] = [tenantId, 'deleted'];
    let paramIndex = 3;

    if (filters?.status) {
      whereClause += ` AND status = $${paramIndex}`;
      values.push(filters.status);
      paramIndex++;
    }

    if (filters?.visibility) {
      whereClause += ` AND visibility = $${paramIndex}`;
      values.push(filters.visibility);
      paramIndex++;
    }

    if (filters?.ownerId) {
      whereClause += ` AND owner_id = $${paramIndex}`;
      values.push(filters.ownerId);
      paramIndex++;
    }

    if (filters?.search) {
      whereClause += ` AND (name ILIKE $${paramIndex} OR description ILIKE $${paramIndex})`;
      values.push(`%${filters.search}%`);
      paramIndex++;
    }

    if (filters?.tags && filters.tags.length > 0) {
      whereClause += ` AND metadata->>'tags' ?| array[$${paramIndex}]`;
      values.push(filters.tags);
      paramIndex++;
    }

    // Get total count
    const countQuery = `SELECT COUNT(*) FROM projects ${whereClause}`;
    const countResult = await this.db.query(countQuery, values);
    const total = parseInt(countResult.rows[0].count);

    // Get projects
    const query = `
      SELECT * FROM projects ${whereClause}
      ORDER BY updated_at DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;
    values.push(limit, offset);

    const result = await this.db.query(query, values);
    const projects = result.rows.map(row => this.mapRowToProject(row));

    return { projects, total };
  }

  async findByOwner(
    ownerId: string,
    page: number = 1,
    limit: number = 10
  ): Promise<ProjectListResult> {
    const offset = (page - 1) * limit;

    // Get total count
    const countQuery = 'SELECT COUNT(*) FROM projects WHERE owner_id = $1 AND status != $2';
    const countResult = await this.db.query(countQuery, [ownerId, 'deleted']);
    const total = parseInt(countResult.rows[0].count);

    // Get projects
    const query = `
      SELECT * FROM projects 
      WHERE owner_id = $1 AND status != $2
      ORDER BY updated_at DESC
      LIMIT $3 OFFSET $4
    `;

    const result = await this.db.query(query, [ownerId, 'deleted', limit, offset]);
    const projects = result.rows.map(row => this.mapRowToProject(row));

    return { projects, total };
  }

  async update(id: string, data: UpdateProjectData): Promise<Project | null> {
    const fields: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (data.name !== undefined) {
      fields.push(`name = $${paramIndex}`);
      values.push(data.name);
      paramIndex++;
    }

    if (data.description !== undefined) {
      fields.push(`description = $${paramIndex}`);
      values.push(data.description);
      paramIndex++;
    }

    if (data.status !== undefined) {
      fields.push(`status = $${paramIndex}`);
      values.push(data.status);
      paramIndex++;
    }

    if (data.visibility !== undefined) {
      fields.push(`visibility = $${paramIndex}`);
      values.push(data.visibility);
      paramIndex++;
    }

    if (data.settings !== undefined) {
      fields.push(`settings = settings || $${paramIndex}::jsonb`);
      values.push(JSON.stringify(data.settings));
      paramIndex++;
    }

    if (data.metadata !== undefined) {
      fields.push(`metadata = metadata || $${paramIndex}::jsonb`);
      values.push(JSON.stringify(data.metadata));
      paramIndex++;
    }

    if (fields.length === 0) {
      return this.findById(id);
    }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE projects 
      SET ${fields.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows.length > 0 ? this.mapRowToProject(result.rows[0]) : null;
  }

  async delete(id: string): Promise<boolean> {
    const query = 'UPDATE projects SET status = $1, updated_at = NOW() WHERE id = $2';
    const result = await this.db.query(query, ['deleted', id]);
    return result.rowCount > 0;
  }

  async hardDelete(id: string): Promise<boolean> {
    const query = 'DELETE FROM projects WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async isNameTaken(name: string, tenantId: string, excludeId?: string): Promise<boolean> {
    let query = 'SELECT id FROM projects WHERE name = $1 AND tenant_id = $2 AND status != $3';
    const values: any[] = [name, tenantId, 'deleted'];

    if (excludeId) {
      query += ' AND id != $4';
      values.push(excludeId);
    }

    const result = await this.db.query(query, values);
    return result.rows.length > 0;
  }

  async getProjectStats(tenantId: string): Promise<{
    totalProjects: number;
    activeProjects: number;
    archivedProjects: number;
    totalSize: number;
    totalFiles: number;
  }> {
    const query = `
      SELECT 
        COUNT(*) as total_projects,
        COUNT(*) FILTER (WHERE status = 'active') as active_projects,
        COUNT(*) FILTER (WHERE status = 'archived') as archived_projects,
        COALESCE(SUM((metadata->>'totalSize')::bigint), 0) as total_size,
        COALESCE(SUM((metadata->>'fileCount')::int), 0) as total_files
      FROM projects 
      WHERE tenant_id = $1 AND status != $2
    `;

    const result = await this.db.query(query, [tenantId, 'deleted']);
    const row = result.rows[0];

    return {
      totalProjects: parseInt(row.total_projects),
      activeProjects: parseInt(row.active_projects),
      archivedProjects: parseInt(row.archived_projects),
      totalSize: parseInt(row.total_size),
      totalFiles: parseInt(row.total_files)
    };
  }

  async updateMetadata(id: string, metadata: Partial<ProjectMetadata>): Promise<boolean> {
    const query = `
      UPDATE projects 
      SET metadata = metadata || $1::jsonb, updated_at = NOW()
      WHERE id = $2
    `;

    const result = await this.db.query(query, [JSON.stringify(metadata), id]);
    return result.rowCount > 0;
  }

  async addCollaborator(projectId: string, userId: string): Promise<boolean> {
    const query = `
      UPDATE projects 
      SET metadata = jsonb_set(
        metadata, 
        '{collaborators}', 
        (metadata->'collaborators') || $1::jsonb
      ),
      updated_at = NOW()
      WHERE id = $2 AND NOT (metadata->'collaborators' ? $3)
    `;

    const result = await this.db.query(query, [JSON.stringify([userId]), projectId, userId]);
    return result.rowCount > 0;
  }

  async removeCollaborator(projectId: string, userId: string): Promise<boolean> {
    const query = `
      UPDATE projects 
      SET metadata = jsonb_set(
        metadata, 
        '{collaborators}', 
        (metadata->'collaborators') - $1
      ),
      updated_at = NOW()
      WHERE id = $2
    `;

    const result = await this.db.query(query, [userId, projectId]);
    return result.rowCount > 0;
  }

  private mapRowToProject(row: any): Project {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      tenantId: row.tenant_id,
      ownerId: row.owner_id,
      template: row.template,
      status: row.status,
      visibility: row.visibility,
      settings: row.settings,
      metadata: row.metadata,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}