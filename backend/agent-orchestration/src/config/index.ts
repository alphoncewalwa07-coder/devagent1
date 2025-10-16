import dotenv from 'dotenv';

dotenv.config();

export const config = {
  // Server configuration
  port: parseInt(process.env.AGENT_SERVICE_PORT || '8003'),
  host: process.env.AGENT_SERVICE_HOST || '0.0.0.0',
  env: process.env.NODE_ENV || 'development',

  // Database configuration
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME || 'devagent',
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'password',
    ssl: process.env.DB_SSL === 'true',
    pool: {
      min: parseInt(process.env.DB_POOL_MIN || '2'),
      max: parseInt(process.env.DB_POOL_MAX || '10'),
      idle: parseInt(process.env.DB_POOL_IDLE || '10000'),
      acquire: parseInt(process.env.DB_POOL_ACQUIRE || '60000'),
    }
  },

  // Redis configuration
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || '',
    db: parseInt(process.env.REDIS_DB || '0'),
    keyPrefix: 'devagent:agent:',
    retryDelayOnFailover: 100,
    maxRetriesPerRequest: 3,
  },

  // JWT configuration
  jwt: {
    secret: process.env.JWT_SECRET || 'your-super-secret-jwt-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },

  // AI Provider configurations
  ai: {
    openai: {
      apiKey: process.env.OPENAI_API_KEY || '',
      model: process.env.OPENAI_MODEL || 'gpt-4',
      maxTokens: parseInt(process.env.OPENAI_MAX_TOKENS || '4096'),
      temperature: parseFloat(process.env.OPENAI_TEMPERATURE || '0.7'),
    },
    anthropic: {
      apiKey: process.env.ANTHROPIC_API_KEY || '',
      model: process.env.ANTHROPIC_MODEL || 'claude-3-sonnet-20240229',
      maxTokens: parseInt(process.env.ANTHROPIC_MAX_TOKENS || '4096'),
      temperature: parseFloat(process.env.ANTHROPIC_TEMPERATURE || '0.7'),
    },
    glm: {
      apiKey: process.env.GLM_API_KEY || '1b3f8431855b4951b5c88ce91750f026.KqGqvF0kFrlgKUC8',
      model: process.env.GLM_MODEL || 'glm-4-flash',
      maxTokens: parseInt(process.env.GLM_MAX_TOKENS || '4096'),
      temperature: parseFloat(process.env.GLM_TEMPERATURE || '0.7'),
      baseURL: process.env.GLM_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4',
    },
    gemini: {
      apiKey: process.env.GEMINI_API_KEY || 'AIzaSyCrVFNwje1BKtUXzOqicFcoPRD8xvrvfwY',
      model: process.env.GEMINI_MODEL || 'gemini-2.0-flash-exp',
      maxTokens: parseInt(process.env.GEMINI_MAX_TOKENS || '4096'),
      temperature: parseFloat(process.env.GEMINI_TEMPERATURE || '0.7'),
      baseURL: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
    },
    defaultProvider: process.env.DEFAULT_AI_PROVIDER || 'glm',
  },

  // Agent configuration
  agent: {
    maxConcurrentTasks: parseInt(process.env.MAX_CONCURRENT_TASKS || '10'),
    taskTimeout: parseInt(process.env.TASK_TIMEOUT || '300000'), // 5 minutes
    maxRetries: parseInt(process.env.MAX_TASK_RETRIES || '3'),
    heartbeatInterval: parseInt(process.env.AGENT_HEARTBEAT_INTERVAL || '30000'), // 30 seconds
    maxIdleTime: parseInt(process.env.MAX_AGENT_IDLE_TIME || '600000'), // 10 minutes
    cleanupInterval: parseInt(process.env.CLEANUP_INTERVAL || '60000'), // 1 minute
  },

  // Queue configuration
  queue: {
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
      password: process.env.REDIS_PASSWORD || '',
      db: parseInt(process.env.REDIS_QUEUE_DB || '1'),
    },
    defaultJobOptions: {
      removeOnComplete: parseInt(process.env.QUEUE_REMOVE_ON_COMPLETE || '100'),
      removeOnFail: parseInt(process.env.QUEUE_REMOVE_ON_FAIL || '50'),
      attempts: parseInt(process.env.QUEUE_MAX_ATTEMPTS || '3'),
      backoff: {
        type: 'exponential',
        delay: parseInt(process.env.QUEUE_BACKOFF_DELAY || '2000'),
      },
    },
  },

  // WebSocket configuration
  websocket: {
    port: parseInt(process.env.WS_PORT || '8004'),
    heartbeatInterval: parseInt(process.env.WS_HEARTBEAT_INTERVAL || '30000'),
    maxConnections: parseInt(process.env.WS_MAX_CONNECTIONS || '1000'),
  },

  // External service URLs
  urls: {
    frontend: process.env.FRONTEND_URL || 'http://localhost:3000',
    apiGateway: process.env.API_GATEWAY_URL || 'http://localhost:8000',
    userManagement: process.env.USER_MANAGEMENT_URL || 'http://localhost:8001',
    projectManagement: process.env.PROJECT_MANAGEMENT_URL || 'http://localhost:8002',
    executionEngine: process.env.EXECUTION_ENGINE_URL || 'http://localhost:8005',
  },

  // Security configuration
  security: {
    rateLimiting: {
      windowMs: parseInt(process.env.RATE_LIMIT_WINDOW || '900000'), // 15 minutes
      max: parseInt(process.env.RATE_LIMIT_MAX || '100'),
    },
    cors: {
      origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:3000'],
      credentials: true,
    },
  },

  // Logging configuration
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    format: process.env.LOG_FORMAT || 'json',
    file: process.env.LOG_FILE || 'logs/agent-orchestration.log',
  },
};