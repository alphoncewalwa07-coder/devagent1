export interface User {
  id: string;
  email: string;
  username: string;
  tenantId: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

export enum UserRole {
  ADMIN = 'admin',
  USER = 'user',
  DEVELOPER = 'developer'
}

export interface Tenant {
  id: string;
  name: string;
  domain: string;
  settings: TenantSettings;
  createdAt: Date;
  updatedAt: Date;
}

export interface TenantSettings {
  maxProjects: number;
  maxUsers: number;
  features: string[];
}

export interface Project {
  id: string;
  name: string;
  description: string;
  tenantId: string;
  ownerId: string;
  settings: ProjectSettings;
  status: ProjectStatus;
  createdAt: Date;
  updatedAt: Date;
}

export enum ProjectStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  ARCHIVED = 'archived'
}

export interface ProjectSettings {
  language: string;
  framework: string;
  aiModel: string;
  maxExecutionTime: number;
}

export interface Agent {
  id: string;
  name: string;
  type: AgentType;
  status: AgentStatus;
  projectId: string;
  tenantId: string;
  config: AgentConfig;
  createdAt: Date;
  updatedAt: Date;
}

export enum AgentType {
  DEVELOPER = 'developer',
  TESTER = 'tester',
  REVIEWER = 'reviewer',
  ARCHITECT = 'architect'
}

export enum AgentStatus {
  IDLE = 'idle',
  WORKING = 'working',
  ERROR = 'error',
  OFFLINE = 'offline'
}

export interface AgentConfig {
  model: string;
  temperature: number;
  maxTokens: number;
  tools: string[];
}

export interface Task {
  id: string;
  title: string;
  description: string;
  type: TaskType;
  status: TaskStatus;
  priority: TaskPriority;
  projectId: string;
  tenantId: string;
  assignedAgentId?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export enum TaskType {
  DEVELOPMENT = 'development',
  TESTING = 'testing',
  REVIEW = 'review',
  DEPLOYMENT = 'deployment'
}

export enum TaskStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled'
}

export enum TaskPriority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  URGENT = 'urgent'
}

export interface ExecutionContext {
  id: string;
  projectId: string;
  tenantId: string;
  containerId?: string;
  environment: Record<string, string>;
  workingDirectory: string;
  status: ExecutionStatus;
  createdAt: Date;
  updatedAt: Date;
}

export enum ExecutionStatus {
  INITIALIZING = 'initializing',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  TERMINATED = 'terminated'
}

export interface FileOperation {
  id: string;
  type: FileOperationType;
  path: string;
  content?: string;
  projectId: string;
  tenantId: string;
  userId: string;
  timestamp: Date;
}

export enum FileOperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  MOVE = 'move',
  COPY = 'copy'
}

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timestamp: Date;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface JwtPayload {
  userId: string;
  tenantId: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl?: boolean;
}

export interface RedisConfig {
  host: string;
  port: number;
  password?: string;
  db?: number;
}

export interface ServiceConfig {
  port: number;
  host: string;
  database: DatabaseConfig;
  redis: RedisConfig;
  jwt: {
    secret: string;
    expiresIn: string;
  };
  cors: {
    origin: string[];
    credentials: boolean;
  };
}