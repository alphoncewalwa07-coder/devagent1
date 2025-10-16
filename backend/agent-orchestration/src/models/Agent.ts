import { DatabaseConnection } from '@devagent/shared';

export interface Agent {
  id: string;
  name: string;
  type: AgentType;
  status: AgentStatus;
  tenantId: string;
  ownerId: string;
  capabilities: AgentCapability[];
  configuration: AgentConfiguration;
  metadata: AgentMetadata;
  createdAt: Date;
  updatedAt: Date;
  lastHeartbeat?: Date;
  currentTaskId?: string;
}

export type AgentType = 
  | 'developer' 
  | 'tester' 
  | 'reviewer' 
  | 'architect' 
  | 'devops' 
  | 'analyst' 
  | 'designer'
  | 'custom';

export type AgentStatus = 
  | 'idle' 
  | 'busy' 
  | 'offline' 
  | 'error' 
  | 'maintenance';

export interface AgentCapability {
  name: string;
  description: string;
  parameters?: Record<string, any>;
  enabled: boolean;
}

export interface AgentConfiguration {
  aiProvider: 'openai' | 'anthropic' | 'custom';
  model: string;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
  tools: string[];
  preferences: Record<string, any>;
  limits: {
    maxConcurrentTasks: number;
    maxTaskDuration: number;
    maxMemoryUsage: number;
  };
}

export interface AgentMetadata {
  version: string;
  description?: string;
  tags: string[];
  performance: {
    tasksCompleted: number;
    averageTaskTime: number;
    successRate: number;
    lastTaskCompletedAt?: Date;
  };
  resources: {
    cpuUsage: number;
    memoryUsage: number;
    diskUsage: number;
  };
}

export interface CreateAgentData {
  name: string;
  type: AgentType;
  tenantId: string;
  ownerId: string;
  capabilities?: AgentCapability[];
  configuration?: Partial<AgentConfiguration>;
  metadata?: Partial<AgentMetadata>;
}

export interface UpdateAgentData {
  name?: string;
  status?: AgentStatus;
  capabilities?: AgentCapability[];
  configuration?: Partial<AgentConfiguration>;
  metadata?: Partial<AgentMetadata>;
}

export class AgentRepository {
  private db: DatabaseConnection;

  constructor(database: DatabaseConnection) {
    this.db = database;
  }

  async create(data: CreateAgentData): Promise<Agent> {
    const defaultConfiguration: AgentConfiguration = {
      aiProvider: 'openai',
      model: 'gpt-4',
      maxTokens: 4096,
      temperature: 0.7,
      systemPrompt: this.getDefaultSystemPrompt(data.type),
      tools: this.getDefaultTools(data.type),
      preferences: {},
      limits: {
        maxConcurrentTasks: 5,
        maxTaskDuration: 300000, // 5 minutes
        maxMemoryUsage: 1024 * 1024 * 1024, // 1GB
      }
    };

    const defaultMetadata: AgentMetadata = {
      version: '1.0.0',
      description: data.metadata?.description || `${data.type} agent`,
      tags: data.metadata?.tags || [data.type],
      performance: {
        tasksCompleted: 0,
        averageTaskTime: 0,
        successRate: 0,
      },
      resources: {
        cpuUsage: 0,
        memoryUsage: 0,
        diskUsage: 0,
      }
    };

    const query = `
      INSERT INTO agents (
        name, type, status, tenant_id, owner_id, capabilities, 
        configuration, metadata, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
      RETURNING *
    `;

    const values = [
      data.name,
      data.type,
      'idle',
      data.tenantId,
      data.ownerId,
      JSON.stringify(data.capabilities || this.getDefaultCapabilities(data.type)),
      JSON.stringify({ ...defaultConfiguration, ...data.configuration }),
      JSON.stringify({ ...defaultMetadata, ...data.metadata })
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToAgent(result.rows[0]);
  }

  async findById(id: string): Promise<Agent | null> {
    const query = 'SELECT * FROM agents WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }

    return this.mapRowToAgent(result.rows[0]);
  }

  async findByTenant(
    tenantId: string,
    page: number = 1,
    limit: number = 10,
    filters?: {
      type?: AgentType;
      status?: AgentStatus;
      ownerId?: string;
      search?: string;
    }
  ): Promise<{ agents: Agent[]; total: number }> {
    let whereClause = 'WHERE tenant_id = $1';
    const values: any[] = [tenantId];
    let paramCount = 1;

    if (filters?.type) {
      whereClause += ` AND type = $${++paramCount}`;
      values.push(filters.type);
    }

    if (filters?.status) {
      whereClause += ` AND status = $${++paramCount}`;
      values.push(filters.status);
    }

    if (filters?.ownerId) {
      whereClause += ` AND owner_id = $${++paramCount}`;
      values.push(filters.ownerId);
    }

    if (filters?.search) {
      whereClause += ` AND (name ILIKE $${++paramCount} OR metadata->>'description' ILIKE $${paramCount})`;
      values.push(`%${filters.search}%`);
    }

    // Get total count
    const countQuery = `SELECT COUNT(*) FROM agents ${whereClause}`;
    const countResult = await this.db.query(countQuery, values);
    const total = parseInt(countResult.rows[0].count);

    // Get paginated results
    const offset = (page - 1) * limit;
    const query = `
      SELECT * FROM agents ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${++paramCount} OFFSET $${++paramCount}
    `;
    values.push(limit, offset);

    const result = await this.db.query(query, values);
    const agents = result.rows.map(row => this.mapRowToAgent(row));

    return { agents, total };
  }

  async update(id: string, data: UpdateAgentData): Promise<Agent | null> {
    const updates: string[] = [];
    const values: any[] = [];
    let paramCount = 0;

    if (data.name !== undefined) {
      updates.push(`name = $${++paramCount}`);
      values.push(data.name);
    }

    if (data.status !== undefined) {
      updates.push(`status = $${++paramCount}`);
      values.push(data.status);
    }

    if (data.capabilities !== undefined) {
      updates.push(`capabilities = $${++paramCount}`);
      values.push(JSON.stringify(data.capabilities));
    }

    if (data.configuration !== undefined) {
      updates.push(`configuration = configuration || $${++paramCount}`);
      values.push(JSON.stringify(data.configuration));
    }

    if (data.metadata !== undefined) {
      updates.push(`metadata = metadata || $${++paramCount}`);
      values.push(JSON.stringify(data.metadata));
    }

    if (updates.length === 0) {
      return this.findById(id);
    }

    updates.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE agents 
      SET ${updates.join(', ')}
      WHERE id = $${++paramCount}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    
    if (result.rows.length === 0) {
      return null;
    }

    return this.mapRowToAgent(result.rows[0]);
  }

  async delete(id: string): Promise<boolean> {
    const query = 'DELETE FROM agents WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async updateHeartbeat(id: string): Promise<void> {
    const query = 'UPDATE agents SET last_heartbeat = NOW() WHERE id = $1';
    await this.db.query(query, [id]);
  }

  async setCurrentTask(id: string, taskId: string | null): Promise<void> {
    const query = 'UPDATE agents SET current_task_id = $1 WHERE id = $2';
    await this.db.query(query, [taskId, id]);
  }

  async findAvailableAgents(
    tenantId: string,
    requiredCapabilities?: string[],
    agentType?: AgentType
  ): Promise<Agent[]> {
    let whereClause = 'WHERE tenant_id = $1 AND status = $2';
    const values: any[] = [tenantId, 'idle'];
    let paramCount = 2;

    if (agentType) {
      whereClause += ` AND type = $${++paramCount}`;
      values.push(agentType);
    }

    if (requiredCapabilities && requiredCapabilities.length > 0) {
      whereClause += ` AND capabilities @> $${++paramCount}`;
      values.push(JSON.stringify(requiredCapabilities.map(cap => ({ name: cap, enabled: true }))));
    }

    const query = `
      SELECT * FROM agents ${whereClause}
      ORDER BY 
        (metadata->'performance'->>'successRate')::float DESC,
        (metadata->'performance'->>'averageTaskTime')::float ASC
    `;

    const result = await this.db.query(query, values);
    return result.rows.map(row => this.mapRowToAgent(row));
  }

  async getAgentStats(tenantId: string): Promise<any> {
    const query = `
      SELECT 
        COUNT(*) as total_agents,
        COUNT(*) FILTER (WHERE status = 'idle') as idle_agents,
        COUNT(*) FILTER (WHERE status = 'busy') as busy_agents,
        COUNT(*) FILTER (WHERE status = 'offline') as offline_agents,
        COUNT(*) FILTER (WHERE status = 'error') as error_agents,
        AVG((metadata->'performance'->>'successRate')::float) as avg_success_rate,
        AVG((metadata->'performance'->>'averageTaskTime')::float) as avg_task_time,
        SUM((metadata->'performance'->>'tasksCompleted')::int) as total_tasks_completed
      FROM agents 
      WHERE tenant_id = $1
    `;

    const result = await this.db.query(query, [tenantId]);
    return result.rows[0];
  }

  private mapRowToAgent(row: any): Agent {
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      status: row.status,
      tenantId: row.tenant_id,
      ownerId: row.owner_id,
      capabilities: row.capabilities,
      configuration: row.configuration,
      metadata: row.metadata,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastHeartbeat: row.last_heartbeat,
      currentTaskId: row.current_task_id,
    };
  }

  private getDefaultSystemPrompt(type: AgentType): string {
    const prompts = {
      developer: 'You are an expert software developer. You write clean, efficient, and well-documented code. You follow best practices and coding standards.',
      tester: 'You are a quality assurance expert. You create comprehensive test cases, identify bugs, and ensure software quality.',
      reviewer: 'You are a code review expert. You provide constructive feedback, identify potential issues, and suggest improvements.',
      architect: 'You are a software architect. You design scalable, maintainable systems and make high-level technical decisions.',
      devops: 'You are a DevOps engineer. You manage infrastructure, deployments, and ensure system reliability.',
      analyst: 'You are a business analyst. You analyze requirements, document specifications, and bridge business and technical needs.',
      designer: 'You are a UX/UI designer. You create user-friendly interfaces and ensure great user experiences.',
      custom: 'You are a specialized AI agent. Follow the specific instructions provided for your role.',
    };

    return prompts[type] || prompts.custom;
  }

  private getDefaultTools(type: AgentType): string[] {
    const tools = {
      developer: ['code_editor', 'file_manager', 'terminal', 'git', 'debugger'],
      tester: ['test_runner', 'bug_tracker', 'performance_monitor', 'security_scanner'],
      reviewer: ['code_analyzer', 'diff_viewer', 'documentation_checker', 'style_checker'],
      architect: ['diagram_creator', 'documentation_generator', 'dependency_analyzer'],
      devops: ['container_manager', 'deployment_tool', 'monitoring_dashboard', 'log_analyzer'],
      analyst: ['requirement_tracker', 'documentation_tool', 'workflow_designer'],
      designer: ['design_tool', 'prototype_creator', 'asset_manager'],
      custom: ['basic_tools'],
    };

    return tools[type] || tools.custom;
  }

  private getDefaultCapabilities(type: AgentType): AgentCapability[] {
    const capabilities = {
      developer: [
        { name: 'code_generation', description: 'Generate code in various languages', enabled: true },
        { name: 'code_review', description: 'Review and analyze code', enabled: true },
        { name: 'debugging', description: 'Debug and fix code issues', enabled: true },
        { name: 'refactoring', description: 'Refactor and optimize code', enabled: true },
      ],
      tester: [
        { name: 'test_creation', description: 'Create test cases and scenarios', enabled: true },
        { name: 'bug_detection', description: 'Identify and report bugs', enabled: true },
        { name: 'performance_testing', description: 'Test application performance', enabled: true },
        { name: 'security_testing', description: 'Test for security vulnerabilities', enabled: true },
      ],
      reviewer: [
        { name: 'code_analysis', description: 'Analyze code quality and structure', enabled: true },
        { name: 'best_practices', description: 'Ensure coding best practices', enabled: true },
        { name: 'documentation_review', description: 'Review documentation quality', enabled: true },
      ],
      architect: [
        { name: 'system_design', description: 'Design system architecture', enabled: true },
        { name: 'technology_selection', description: 'Select appropriate technologies', enabled: true },
        { name: 'scalability_planning', description: 'Plan for system scalability', enabled: true },
      ],
      devops: [
        { name: 'deployment', description: 'Deploy applications and services', enabled: true },
        { name: 'monitoring', description: 'Monitor system health and performance', enabled: true },
        { name: 'infrastructure_management', description: 'Manage infrastructure resources', enabled: true },
      ],
      analyst: [
        { name: 'requirement_analysis', description: 'Analyze business requirements', enabled: true },
        { name: 'documentation', description: 'Create technical documentation', enabled: true },
        { name: 'process_optimization', description: 'Optimize business processes', enabled: true },
      ],
      designer: [
        { name: 'ui_design', description: 'Design user interfaces', enabled: true },
        { name: 'ux_optimization', description: 'Optimize user experience', enabled: true },
        { name: 'prototyping', description: 'Create interactive prototypes', enabled: true },
      ],
      custom: [
        { name: 'general_assistance', description: 'Provide general assistance', enabled: true },
      ],
    };

    return capabilities[type] || capabilities.custom;
  }
}