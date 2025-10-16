import { DatabaseConnection } from '@devagent/shared';

export interface ExecutionSession {
  id: string;
  tenantId: string;
  userId: string;
  projectId?: string;
  taskId?: string;
  agentId?: string;
  language: string;
  environment: string;
  status: ExecutionStatus;
  containerId?: string;
  containerImage: string;
  workspaceId: string;
  configuration: ExecutionConfiguration;
  metadata: ExecutionMetadata;
  createdAt: Date;
  updatedAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  lastActivityAt?: Date;
}

export type ExecutionStatus = 
  | 'pending'
  | 'initializing'
  | 'running'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled'
  | 'cleanup';

export interface ExecutionConfiguration {
  memory: number; // MB
  cpus: number;
  diskSpace: number; // MB
  timeout: number; // milliseconds
  networkAccess: boolean;
  allowedPorts: number[];
  environmentVariables: Record<string, string>;
  workingDirectory: string;
  entrypoint?: string;
  command?: string[];
  volumes: VolumeMount[];
  securityOptions: SecurityOptions;
}

export interface VolumeMount {
  source: string;
  target: string;
  readOnly: boolean;
}

export interface SecurityOptions {
  readOnlyRootFilesystem: boolean;
  noNewPrivileges: boolean;
  dropCapabilities: string[];
  addCapabilities: string[];
  seccompProfile?: string;
  apparmorProfile?: string;
  selinuxOptions?: Record<string, string>;
}

export interface ExecutionMetadata {
  version: string;
  description?: string;
  tags: string[];
  resources: ResourceUsage;
  performance: PerformanceMetrics;
  logs: LogEntry[];
  files: FileInfo[];
}

export interface ResourceUsage {
  cpuUsage: number; // percentage
  memoryUsage: number; // bytes
  diskUsage: number; // bytes
  networkIn: number; // bytes
  networkOut: number; // bytes
  lastUpdated: Date;
}

export interface PerformanceMetrics {
  executionTime: number; // milliseconds
  initializationTime: number; // milliseconds
  cleanupTime: number; // milliseconds
  throughput: number; // operations per second
  errorRate: number; // percentage
}

export interface LogEntry {
  timestamp: Date;
  level: 'debug' | 'info' | 'warn' | 'error';
  source: 'system' | 'container' | 'application';
  message: string;
  data?: any;
}

export interface FileInfo {
  path: string;
  name: string;
  size: number;
  type: 'file' | 'directory';
  mimeType?: string;
  permissions: string;
  createdAt: Date;
  modifiedAt: Date;
}

export interface CreateExecutionSessionData {
  tenantId: string;
  userId: string;
  projectId?: string;
  taskId?: string;
  agentId?: string;
  language: string;
  environment: string;
  configuration?: Partial<ExecutionConfiguration>;
  metadata?: Partial<ExecutionMetadata>;
}

export interface UpdateExecutionSessionData {
  status?: ExecutionStatus;
  containerId?: string;
  configuration?: Partial<ExecutionConfiguration>;
  metadata?: Partial<ExecutionMetadata>;
  startedAt?: Date;
  completedAt?: Date;
  lastActivityAt?: Date;
}

export interface ExecutionSessionFilter {
  status?: ExecutionStatus;
  language?: string;
  environment?: string;
  userId?: string;
  projectId?: string;
  taskId?: string;
  agentId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
}

export class ExecutionSessionRepository {
  private db: DatabaseConnection;

  constructor(database: DatabaseConnection) {
    this.db = database;
  }

  async create(data: CreateExecutionSessionData): Promise<ExecutionSession> {
    const id = this.generateId();
    const now = new Date();
    
    const defaultConfiguration: ExecutionConfiguration = {
      memory: 512,
      cpus: 1.0,
      diskSpace: 1024,
      timeout: 300000,
      networkAccess: false,
      allowedPorts: [],
      environmentVariables: {},
      workingDirectory: '/workspace',
      volumes: [],
      securityOptions: {
        readOnlyRootFilesystem: false,
        noNewPrivileges: true,
        dropCapabilities: ['ALL'],
        addCapabilities: []
      }
    };

    const defaultMetadata: ExecutionMetadata = {
      version: '1.0.0',
      tags: [],
      resources: {
        cpuUsage: 0,
        memoryUsage: 0,
        diskUsage: 0,
        networkIn: 0,
        networkOut: 0,
        lastUpdated: now
      },
      performance: {
        executionTime: 0,
        initializationTime: 0,
        cleanupTime: 0,
        throughput: 0,
        errorRate: 0
      },
      logs: [],
      files: []
    };

    const session: ExecutionSession = {
      id,
      tenantId: data.tenantId,
      userId: data.userId,
      projectId: data.projectId,
      taskId: data.taskId,
      agentId: data.agentId,
      language: data.language,
      environment: data.environment,
      status: 'pending',
      containerImage: this.getContainerImage(data.language, data.environment),
      workspaceId: this.generateWorkspaceId(),
      configuration: { ...defaultConfiguration, ...data.configuration },
      metadata: { ...defaultMetadata, ...data.metadata },
      createdAt: now,
      updatedAt: now
    };

    const query = `
      INSERT INTO execution_sessions (
        id, tenant_id, user_id, project_id, task_id, agent_id,
        language, environment, status, container_image, workspace_id,
        configuration, metadata, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *
    `;

    const values = [
      session.id,
      session.tenantId,
      session.userId,
      session.projectId,
      session.taskId,
      session.agentId,
      session.language,
      session.environment,
      session.status,
      session.containerImage,
      session.workspaceId,
      JSON.stringify(session.configuration),
      JSON.stringify(session.metadata),
      session.createdAt,
      session.updatedAt
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToSession(result.rows[0]);
  }

  async findById(id: string): Promise<ExecutionSession | null> {
    const query = 'SELECT * FROM execution_sessions WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    return result.rows.length > 0 ? this.mapRowToSession(result.rows[0]) : null;
  }

  async findByTenant(
    tenantId: string,
    page: number = 1,
    limit: number = 10,
    filters: ExecutionSessionFilter = {}
  ): Promise<{ sessions: ExecutionSession[]; total: number }> {
    let whereClause = 'WHERE tenant_id = $1';
    const values: any[] = [tenantId];
    let paramCount = 1;

    // Apply filters
    if (filters.status) {
      whereClause += ` AND status = $${++paramCount}`;
      values.push(filters.status);
    }

    if (filters.language) {
      whereClause += ` AND language = $${++paramCount}`;
      values.push(filters.language);
    }

    if (filters.environment) {
      whereClause += ` AND environment = $${++paramCount}`;
      values.push(filters.environment);
    }

    if (filters.userId) {
      whereClause += ` AND user_id = $${++paramCount}`;
      values.push(filters.userId);
    }

    if (filters.projectId) {
      whereClause += ` AND project_id = $${++paramCount}`;
      values.push(filters.projectId);
    }

    if (filters.taskId) {
      whereClause += ` AND task_id = $${++paramCount}`;
      values.push(filters.taskId);
    }

    if (filters.agentId) {
      whereClause += ` AND agent_id = $${++paramCount}`;
      values.push(filters.agentId);
    }

    if (filters.dateFrom) {
      whereClause += ` AND created_at >= $${++paramCount}`;
      values.push(filters.dateFrom);
    }

    if (filters.dateTo) {
      whereClause += ` AND created_at <= $${++paramCount}`;
      values.push(filters.dateTo);
    }

    if (filters.search) {
      whereClause += ` AND (language ILIKE $${++paramCount} OR environment ILIKE $${paramCount})`;
      values.push(`%${filters.search}%`);
    }

    // Count query
    const countQuery = `SELECT COUNT(*) FROM execution_sessions ${whereClause}`;
    const countResult = await this.db.query(countQuery, values);
    const total = parseInt(countResult.rows[0].count);

    // Data query with pagination
    const offset = (page - 1) * limit;
    const dataQuery = `
      SELECT * FROM execution_sessions 
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${++paramCount} OFFSET $${++paramCount}
    `;
    values.push(limit, offset);

    const dataResult = await this.db.query(dataQuery, values);
    const sessions = dataResult.rows.map(row => this.mapRowToSession(row));

    return { sessions, total };
  }

  async update(id: string, data: UpdateExecutionSessionData): Promise<ExecutionSession | null> {
    const session = await this.findById(id);
    if (!session) {
      return null;
    }

    const updates: string[] = [];
    const values: any[] = [];
    let paramCount = 0;

    if (data.status !== undefined) {
      updates.push(`status = $${++paramCount}`);
      values.push(data.status);
    }

    if (data.containerId !== undefined) {
      updates.push(`container_id = $${++paramCount}`);
      values.push(data.containerId);
    }

    if (data.configuration) {
      const updatedConfiguration = { ...session.configuration, ...data.configuration };
      updates.push(`configuration = $${++paramCount}`);
      values.push(JSON.stringify(updatedConfiguration));
    }

    if (data.metadata) {
      const updatedMetadata = { ...session.metadata, ...data.metadata };
      updates.push(`metadata = $${++paramCount}`);
      values.push(JSON.stringify(updatedMetadata));
    }

    if (data.startedAt !== undefined) {
      updates.push(`started_at = $${++paramCount}`);
      values.push(data.startedAt);
    }

    if (data.completedAt !== undefined) {
      updates.push(`completed_at = $${++paramCount}`);
      values.push(data.completedAt);
    }

    if (data.lastActivityAt !== undefined) {
      updates.push(`last_activity_at = $${++paramCount}`);
      values.push(data.lastActivityAt);
    }

    updates.push(`updated_at = $${++paramCount}`);
    values.push(new Date());

    values.push(id);
    const query = `
      UPDATE execution_sessions 
      SET ${updates.join(', ')}
      WHERE id = $${++paramCount}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows.length > 0 ? this.mapRowToSession(result.rows[0]) : null;
  }

  async delete(id: string): Promise<boolean> {
    const query = 'DELETE FROM execution_sessions WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async findActiveSessions(tenantId: string): Promise<ExecutionSession[]> {
    const query = `
      SELECT * FROM execution_sessions 
      WHERE tenant_id = $1 AND status IN ('pending', 'initializing', 'running')
      ORDER BY created_at ASC
    `;
    const result = await this.db.query(query, [tenantId]);
    return result.rows.map(row => this.mapRowToSession(row));
  }

  async findExpiredSessions(): Promise<ExecutionSession[]> {
    const query = `
      SELECT * FROM execution_sessions 
      WHERE status IN ('running', 'initializing') 
      AND (
        (started_at IS NOT NULL AND started_at < NOW() - INTERVAL '1 hour') OR
        (created_at < NOW() - INTERVAL '2 hours')
      )
    `;
    const result = await this.db.query(query);
    return result.rows.map(row => this.mapRowToSession(row));
  }

  async getSessionStats(tenantId: string): Promise<any> {
    const query = `
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN status = 'running' THEN 1 END) as running,
        COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
        COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed,
        COUNT(CASE WHEN status = 'timeout' THEN 1 END) as timeout,
        COUNT(CASE WHEN created_at >= NOW() - INTERVAL '24 hours' THEN 1 END) as last_24h,
        AVG(EXTRACT(EPOCH FROM (completed_at - started_at)) * 1000) as avg_execution_time
      FROM execution_sessions 
      WHERE tenant_id = $1
    `;
    const result = await this.db.query(query, [tenantId]);
    return result.rows[0];
  }

  private mapRowToSession(row: any): ExecutionSession {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      userId: row.user_id,
      projectId: row.project_id,
      taskId: row.task_id,
      agentId: row.agent_id,
      language: row.language,
      environment: row.environment,
      status: row.status,
      containerId: row.container_id,
      containerImage: row.container_image,
      workspaceId: row.workspace_id,
      configuration: JSON.parse(row.configuration),
      metadata: JSON.parse(row.metadata),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      lastActivityAt: row.last_activity_at
    };
  }

  private generateId(): string {
    return `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private generateWorkspaceId(): string {
    return `ws_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private getContainerImage(language: string, environment: string): string {
    const imageMap: Record<string, string> = {
      javascript: 'node:18-alpine',
      typescript: 'node:18-alpine',
      python: 'python:3.11-alpine',
      java: 'openjdk:17-alpine',
      go: 'golang:1.21-alpine',
      rust: 'rust:1.75-alpine',
      cpp: 'gcc:13-alpine',
      c: 'gcc:13-alpine',
      csharp: 'mcr.microsoft.com/dotnet/sdk:8.0-alpine',
      php: 'php:8.3-alpine',
      ruby: 'ruby:3.2-alpine',
      shell: 'alpine:3.18',
      bash: 'alpine:3.18'
    };

    return imageMap[language.toLowerCase()] || 'alpine:3.18';
  }
}