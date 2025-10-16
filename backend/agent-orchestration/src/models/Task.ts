import { DatabaseConnection } from '@devagent/shared';

export interface Task {
  id: string;
  title: string;
  description: string;
  type: TaskType;
  status: TaskStatus;
  priority: TaskPriority;
  tenantId: string;
  projectId?: string;
  assignedAgentId?: string;
  createdBy: string;
  assignedBy?: string;
  input: TaskInput;
  output?: TaskOutput;
  metadata: TaskMetadata;
  createdAt: Date;
  updatedAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  dueDate?: Date;
}

export type TaskType = 
  | 'code_generation'
  | 'code_review'
  | 'testing'
  | 'debugging'
  | 'refactoring'
  | 'documentation'
  | 'deployment'
  | 'analysis'
  | 'design'
  | 'custom';

export type TaskStatus = 
  | 'pending'
  | 'queued'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timeout';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface TaskInput {
  prompt: string;
  context?: Record<string, any>;
  files?: string[];
  parameters?: Record<string, any>;
  requirements?: string[];
  constraints?: string[];
}

export interface TaskOutput {
  result: any;
  files?: TaskFile[];
  logs?: string[];
  metrics?: TaskMetrics;
  feedback?: string;
  error?: string;
}

export interface TaskFile {
  path: string;
  content: string;
  type: 'created' | 'modified' | 'deleted';
  mimeType?: string;
}

export interface TaskMetrics {
  executionTime: number;
  tokensUsed: number;
  cost: number;
  memoryUsage: number;
  cpuUsage: number;
}

export interface TaskMetadata {
  version: string;
  tags: string[];
  dependencies: string[];
  estimatedDuration?: number;
  actualDuration?: number;
  retryCount: number;
  maxRetries: number;
  parentTaskId?: string;
  childTaskIds: string[];
  workflow?: {
    stepIndex: number;
    totalSteps: number;
    workflowId: string;
  };
}

export interface CreateTaskData {
  title: string;
  description: string;
  type: TaskType;
  priority?: TaskPriority;
  tenantId: string;
  projectId?: string;
  createdBy: string;
  input: TaskInput;
  metadata?: Partial<TaskMetadata>;
  dueDate?: Date;
}

export interface UpdateTaskData {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignedAgentId?: string;
  assignedBy?: string;
  output?: TaskOutput;
  metadata?: Partial<TaskMetadata>;
  startedAt?: Date;
  completedAt?: Date;
}

export interface TaskFilter {
  status?: TaskStatus;
  type?: TaskType;
  priority?: TaskPriority;
  assignedAgentId?: string;
  projectId?: string;
  createdBy?: string;
  search?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

export class TaskRepository {
  private db: DatabaseConnection;

  constructor(database: DatabaseConnection) {
    this.db = database;
  }

  async create(data: CreateTaskData): Promise<Task> {
    const defaultMetadata: TaskMetadata = {
      version: '1.0.0',
      tags: data.metadata?.tags || [],
      dependencies: data.metadata?.dependencies || [],
      retryCount: 0,
      maxRetries: data.metadata?.maxRetries || 3,
      childTaskIds: [],
      ...data.metadata
    };

    const query = `
      INSERT INTO tasks (
        title, description, type, status, priority, tenant_id, project_id,
        created_by, input, metadata, created_at, updated_at, due_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW(), $11)
      RETURNING *
    `;

    const values = [
      data.title,
      data.description,
      data.type,
      'pending',
      data.priority || 'medium',
      data.tenantId,
      data.projectId,
      data.createdBy,
      JSON.stringify(data.input),
      JSON.stringify(defaultMetadata),
      data.dueDate
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToTask(result.rows[0]);
  }

  async findById(id: string): Promise<Task | null> {
    const query = 'SELECT * FROM tasks WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }

    return this.mapRowToTask(result.rows[0]);
  }

  async findByTenant(
    tenantId: string,
    page: number = 1,
    limit: number = 10,
    filters?: TaskFilter
  ): Promise<{ tasks: Task[]; total: number }> {
    let whereClause = 'WHERE tenant_id = $1';
    const values: any[] = [tenantId];
    let paramCount = 1;

    if (filters?.status) {
      whereClause += ` AND status = $${++paramCount}`;
      values.push(filters.status);
    }

    if (filters?.type) {
      whereClause += ` AND type = $${++paramCount}`;
      values.push(filters.type);
    }

    if (filters?.priority) {
      whereClause += ` AND priority = $${++paramCount}`;
      values.push(filters.priority);
    }

    if (filters?.assignedAgentId) {
      whereClause += ` AND assigned_agent_id = $${++paramCount}`;
      values.push(filters.assignedAgentId);
    }

    if (filters?.projectId) {
      whereClause += ` AND project_id = $${++paramCount}`;
      values.push(filters.projectId);
    }

    if (filters?.createdBy) {
      whereClause += ` AND created_by = $${++paramCount}`;
      values.push(filters.createdBy);
    }

    if (filters?.search) {
      whereClause += ` AND (title ILIKE $${++paramCount} OR description ILIKE $${paramCount})`;
      values.push(`%${filters.search}%`);
    }

    if (filters?.dateFrom) {
      whereClause += ` AND created_at >= $${++paramCount}`;
      values.push(filters.dateFrom);
    }

    if (filters?.dateTo) {
      whereClause += ` AND created_at <= $${++paramCount}`;
      values.push(filters.dateTo);
    }

    // Get total count
    const countQuery = `SELECT COUNT(*) FROM tasks ${whereClause}`;
    const countResult = await this.db.query(countQuery, values);
    const total = parseInt(countResult.rows[0].count);

    // Get paginated results
    const offset = (page - 1) * limit;
    const query = `
      SELECT * FROM tasks ${whereClause}
      ORDER BY 
        CASE priority 
          WHEN 'urgent' THEN 1 
          WHEN 'high' THEN 2 
          WHEN 'medium' THEN 3 
          WHEN 'low' THEN 4 
        END,
        created_at DESC
      LIMIT $${++paramCount} OFFSET $${++paramCount}
    `;
    values.push(limit, offset);

    const result = await this.db.query(query, values);
    const tasks = result.rows.map(row => this.mapRowToTask(row));

    return { tasks, total };
  }

  async update(id: string, data: UpdateTaskData): Promise<Task | null> {
    const updates: string[] = [];
    const values: any[] = [];
    let paramCount = 0;

    if (data.title !== undefined) {
      updates.push(`title = $${++paramCount}`);
      values.push(data.title);
    }

    if (data.description !== undefined) {
      updates.push(`description = $${++paramCount}`);
      values.push(data.description);
    }

    if (data.status !== undefined) {
      updates.push(`status = $${++paramCount}`);
      values.push(data.status);
    }

    if (data.priority !== undefined) {
      updates.push(`priority = $${++paramCount}`);
      values.push(data.priority);
    }

    if (data.assignedAgentId !== undefined) {
      updates.push(`assigned_agent_id = $${++paramCount}`);
      values.push(data.assignedAgentId);
    }

    if (data.assignedBy !== undefined) {
      updates.push(`assigned_by = $${++paramCount}`);
      values.push(data.assignedBy);
    }

    if (data.output !== undefined) {
      updates.push(`output = $${++paramCount}`);
      values.push(JSON.stringify(data.output));
    }

    if (data.metadata !== undefined) {
      updates.push(`metadata = metadata || $${++paramCount}`);
      values.push(JSON.stringify(data.metadata));
    }

    if (data.startedAt !== undefined) {
      updates.push(`started_at = $${++paramCount}`);
      values.push(data.startedAt);
    }

    if (data.completedAt !== undefined) {
      updates.push(`completed_at = $${++paramCount}`);
      values.push(data.completedAt);
    }

    if (updates.length === 0) {
      return this.findById(id);
    }

    updates.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE tasks 
      SET ${updates.join(', ')}
      WHERE id = $${++paramCount}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    
    if (result.rows.length === 0) {
      return null;
    }

    return this.mapRowToTask(result.rows[0]);
  }

  async delete(id: string): Promise<boolean> {
    const query = 'DELETE FROM tasks WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async findPendingTasks(limit: number = 10): Promise<Task[]> {
    const query = `
      SELECT * FROM tasks 
      WHERE status = 'pending' 
      ORDER BY 
        CASE priority 
          WHEN 'urgent' THEN 1 
          WHEN 'high' THEN 2 
          WHEN 'medium' THEN 3 
          WHEN 'low' THEN 4 
        END,
        created_at ASC
      LIMIT $1
    `;

    const result = await this.db.query(query, [limit]);
    return result.rows.map(row => this.mapRowToTask(row));
  }

  async findTasksByAgent(agentId: string, status?: TaskStatus): Promise<Task[]> {
    let query = 'SELECT * FROM tasks WHERE assigned_agent_id = $1';
    const values: any[] = [agentId];

    if (status) {
      query += ' AND status = $2';
      values.push(status);
    }

    query += ' ORDER BY created_at DESC';

    const result = await this.db.query(query, values);
    return result.rows.map(row => this.mapRowToTask(row));
  }

  async findOverdueTasks(): Promise<Task[]> {
    const query = `
      SELECT * FROM tasks 
      WHERE due_date < NOW() 
      AND status NOT IN ('completed', 'failed', 'cancelled')
      ORDER BY due_date ASC
    `;

    const result = await this.db.query(query);
    return result.rows.map(row => this.mapRowToTask(row));
  }

  async getTaskStats(tenantId: string): Promise<any> {
    const query = `
      SELECT 
        COUNT(*) as total_tasks,
        COUNT(*) FILTER (WHERE status = 'pending') as pending_tasks,
        COUNT(*) FILTER (WHERE status = 'in_progress') as in_progress_tasks,
        COUNT(*) FILTER (WHERE status = 'completed') as completed_tasks,
        COUNT(*) FILTER (WHERE status = 'failed') as failed_tasks,
        AVG(EXTRACT(EPOCH FROM (completed_at - started_at))) as avg_completion_time,
        COUNT(*) FILTER (WHERE due_date < NOW() AND status NOT IN ('completed', 'failed', 'cancelled')) as overdue_tasks
      FROM tasks 
      WHERE tenant_id = $1
    `;

    const result = await this.db.query(query, [tenantId]);
    return result.rows[0];
  }

  async incrementRetryCount(id: string): Promise<Task | null> {
    const query = `
      UPDATE tasks 
      SET metadata = jsonb_set(metadata, '{retryCount}', ((metadata->>'retryCount')::int + 1)::text::jsonb),
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;

    const result = await this.db.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }

    return this.mapRowToTask(result.rows[0]);
  }

  private mapRowToTask(row: any): Task {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      type: row.type,
      status: row.status,
      priority: row.priority,
      tenantId: row.tenant_id,
      projectId: row.project_id,
      assignedAgentId: row.assigned_agent_id,
      createdBy: row.created_by,
      assignedBy: row.assigned_by,
      input: row.input,
      output: row.output,
      metadata: row.metadata,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      dueDate: row.due_date,
    };
  }
}