import { Tenant as ITenant, TenantSettings } from '@devagent/shared';

export interface TenantModel extends ITenant {
  isActive: boolean;
  subscriptionPlan: string;
  subscriptionExpires?: Date;
}

export interface CreateTenantData {
  name: string;
  domain: string;
  settings?: TenantSettings;
  subscriptionPlan?: string;
}

export interface UpdateTenantData {
  name?: string;
  domain?: string;
  settings?: TenantSettings;
  isActive?: boolean;
  subscriptionPlan?: string;
  subscriptionExpires?: Date;
}

export class TenantRepository {
  private db: any;

  constructor(database: any) {
    this.db = database;
  }

  async create(tenantData: CreateTenantData): Promise<TenantModel> {
    const defaultSettings: TenantSettings = {
      maxProjects: 10,
      maxUsers: 100,
      features: ['basic', 'projects', 'agents']
    };

    const query = `
      INSERT INTO tenants (
        id, name, domain, settings, is_active, 
        subscription_plan, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, true, $4, NOW(), NOW()
      ) RETURNING *
    `;
    
    const values = [
      tenantData.name,
      tenantData.domain,
      JSON.stringify(tenantData.settings || defaultSettings),
      tenantData.subscriptionPlan || 'basic'
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToTenant(result.rows[0]);
  }

  async findById(id: string): Promise<TenantModel | null> {
    const query = 'SELECT * FROM tenants WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToTenant(result.rows[0]);
  }

  async findByDomain(domain: string): Promise<TenantModel | null> {
    const query = 'SELECT * FROM tenants WHERE domain = $1';
    const result = await this.db.query(query, [domain]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToTenant(result.rows[0]);
  }

  async findAll(page: number = 1, limit: number = 10): Promise<{
    tenants: TenantModel[];
    total: number;
  }> {
    const offset = (page - 1) * limit;
    
    const countQuery = 'SELECT COUNT(*) FROM tenants';
    const countResult = await this.db.query(countQuery);
    const total = parseInt(countResult.rows[0].count);

    const query = `
      SELECT * FROM tenants 
      ORDER BY created_at DESC 
      LIMIT $1 OFFSET $2
    `;
    const result = await this.db.query(query, [limit, offset]);
    
    const tenants = result.rows.map(row => this.mapRowToTenant(row));
    
    return { tenants, total };
  }

  async update(id: string, tenantData: UpdateTenantData): Promise<TenantModel | null> {
    const fields = [];
    const values = [];
    let paramCount = 1;

    if (tenantData.name !== undefined) {
      fields.push(`name = $${paramCount++}`);
      values.push(tenantData.name);
    }

    if (tenantData.domain !== undefined) {
      fields.push(`domain = $${paramCount++}`);
      values.push(tenantData.domain);
    }

    if (tenantData.settings !== undefined) {
      fields.push(`settings = $${paramCount++}`);
      values.push(JSON.stringify(tenantData.settings));
    }

    if (tenantData.isActive !== undefined) {
      fields.push(`is_active = $${paramCount++}`);
      values.push(tenantData.isActive);
    }

    if (tenantData.subscriptionPlan !== undefined) {
      fields.push(`subscription_plan = $${paramCount++}`);
      values.push(tenantData.subscriptionPlan);
    }

    if (tenantData.subscriptionExpires !== undefined) {
      fields.push(`subscription_expires = $${paramCount++}`);
      values.push(tenantData.subscriptionExpires);
    }

    if (fields.length === 0) {
      return this.findById(id);
    }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE tenants 
      SET ${fields.join(', ')} 
      WHERE id = $${paramCount} 
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToTenant(result.rows[0]);
  }

  async delete(id: string): Promise<boolean> {
    // First, check if tenant has any users
    const userCountQuery = 'SELECT COUNT(*) FROM users WHERE tenant_id = $1';
    const userCountResult = await this.db.query(userCountQuery, [id]);
    const userCount = parseInt(userCountResult.rows[0].count);

    if (userCount > 0) {
      throw new Error('Cannot delete tenant with existing users');
    }

    const query = 'DELETE FROM tenants WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async isDomainTaken(domain: string, excludeId?: string): Promise<boolean> {
    let query = 'SELECT id FROM tenants WHERE domain = $1';
    const values = [domain];
    
    if (excludeId) {
      query += ' AND id != $2';
      values.push(excludeId);
    }
    
    const result = await this.db.query(query, values);
    return result.rows.length > 0;
  }

  async getUserCount(tenantId: string): Promise<number> {
    const query = 'SELECT COUNT(*) FROM users WHERE tenant_id = $1';
    const result = await this.db.query(query, [tenantId]);
    return parseInt(result.rows[0].count);
  }

  async getProjectCount(tenantId: string): Promise<number> {
    const query = 'SELECT COUNT(*) FROM projects WHERE tenant_id = $1';
    const result = await this.db.query(query, [tenantId]);
    return parseInt(result.rows[0].count);
  }

  async getTenantStats(tenantId: string): Promise<{
    userCount: number;
    projectCount: number;
    activeAgents: number;
    totalExecutions: number;
  }> {
    const userCountQuery = 'SELECT COUNT(*) FROM users WHERE tenant_id = $1';
    const projectCountQuery = 'SELECT COUNT(*) FROM projects WHERE tenant_id = $1';
    const agentCountQuery = 'SELECT COUNT(*) FROM agents WHERE tenant_id = $1 AND status = \'idle\'';
    const executionCountQuery = 'SELECT COUNT(*) FROM executions WHERE tenant_id = $1';

    const [userResult, projectResult, agentResult, executionResult] = await Promise.all([
      this.db.query(userCountQuery, [tenantId]),
      this.db.query(projectCountQuery, [tenantId]),
      this.db.query(agentCountQuery, [tenantId]),
      this.db.query(executionCountQuery, [tenantId])
    ]);

    return {
      userCount: parseInt(userResult.rows[0].count),
      projectCount: parseInt(projectResult.rows[0].count),
      activeAgents: parseInt(agentResult.rows[0].count),
      totalExecutions: parseInt(executionResult.rows[0].count)
    };
  }

  async canCreateUser(tenantId: string): Promise<boolean> {
    const tenant = await this.findById(tenantId);
    if (!tenant) return false;

    const userCount = await this.getUserCount(tenantId);
    return userCount < tenant.settings.maxUsers;
  }

  async canCreateProject(tenantId: string): Promise<boolean> {
    const tenant = await this.findById(tenantId);
    if (!tenant) return false;

    const projectCount = await this.getProjectCount(tenantId);
    return projectCount < tenant.settings.maxProjects;
  }

  async hasFeature(tenantId: string, feature: string): Promise<boolean> {
    const tenant = await this.findById(tenantId);
    if (!tenant) return false;

    return tenant.settings.features.includes(feature);
  }

  private mapRowToTenant(row: any): TenantModel {
    return {
      id: row.id,
      name: row.name,
      domain: row.domain,
      settings: typeof row.settings === 'string' ? JSON.parse(row.settings) : row.settings,
      isActive: row.is_active,
      subscriptionPlan: row.subscription_plan,
      subscriptionExpires: row.subscription_expires,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}