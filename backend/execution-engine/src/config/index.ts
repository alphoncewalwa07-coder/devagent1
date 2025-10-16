import dotenv from 'dotenv';

dotenv.config();

export const config = {
  // Server configuration
  port: parseInt(process.env.PORT || '8004'),
  host: process.env.HOST || '0.0.0.0',
  env: process.env.NODE_ENV || 'development',

  // Database configuration
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME || 'devagent_execution',
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    ssl: process.env.DB_SSL === 'true',
    maxConnections: parseInt(process.env.DB_MAX_CONNECTIONS || '20'),
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000'),
  },

  // Redis configuration
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || '',
    db: parseInt(process.env.REDIS_DB || '0'),
    maxRetriesPerRequest: 3,
    retryDelayOnFailover: 100,
    enableReadyCheck: false,
    maxRetriesPerRequest: null,
  },

  // JWT configuration
  jwt: {
    secret: process.env.JWT_SECRET || 'your-secret-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },

  // Docker configuration
  docker: {
    socketPath: process.env.DOCKER_SOCKET_PATH || '/var/run/docker.sock',
    host: process.env.DOCKER_HOST || undefined,
    port: process.env.DOCKER_PORT ? parseInt(process.env.DOCKER_PORT) : undefined,
    ca: process.env.DOCKER_CA || undefined,
    cert: process.env.DOCKER_CERT || undefined,
    key: process.env.DOCKER_KEY || undefined,
    timeout: parseInt(process.env.DOCKER_TIMEOUT || '30000'),
    version: process.env.DOCKER_API_VERSION || 'v1.41',
  },

  // Execution environment configuration
  execution: {
    // Container limits
    maxMemory: parseInt(process.env.MAX_MEMORY || '512'), // MB
    maxCpus: parseFloat(process.env.MAX_CPUS || '1.0'),
    maxDiskSpace: parseInt(process.env.MAX_DISK_SPACE || '1024'), // MB
    maxExecutionTime: parseInt(process.env.MAX_EXECUTION_TIME || '300000'), // 5 minutes
    maxConcurrentExecutions: parseInt(process.env.MAX_CONCURRENT_EXECUTIONS || '10'),
    
    // Network settings
    networkMode: process.env.NETWORK_MODE || 'none', // Isolated by default
    allowNetworkAccess: process.env.ALLOW_NETWORK_ACCESS === 'true',
    
    // File system settings
    workspaceSize: parseInt(process.env.WORKSPACE_SIZE || '100'), // MB
    allowFileSystem: process.env.ALLOW_FILE_SYSTEM === 'true',
    
    // Security settings
    enableSandbox: process.env.ENABLE_SANDBOX !== 'false',
    allowedCommands: (process.env.ALLOWED_COMMANDS || '').split(',').filter(Boolean),
    blockedCommands: (process.env.BLOCKED_COMMANDS || 'rm,rmdir,del,format,fdisk,mkfs,dd,sudo,su,chmod,chown').split(',').filter(Boolean),
    
    // Container images
    images: {
      node: process.env.NODE_IMAGE || 'node:18-alpine',
      python: process.env.PYTHON_IMAGE || 'python:3.11-alpine',
      java: process.env.JAVA_IMAGE || 'openjdk:17-alpine',
      go: process.env.GO_IMAGE || 'golang:1.21-alpine',
      rust: process.env.RUST_IMAGE || 'rust:1.75-alpine',
      cpp: process.env.CPP_IMAGE || 'gcc:13-alpine',
      csharp: process.env.CSHARP_IMAGE || 'mcr.microsoft.com/dotnet/sdk:8.0-alpine',
      php: process.env.PHP_IMAGE || 'php:8.3-alpine',
      ruby: process.env.RUBY_IMAGE || 'ruby:3.2-alpine',
      shell: process.env.SHELL_IMAGE || 'alpine:3.18',
    },
    
    // Cleanup settings
    cleanupInterval: parseInt(process.env.CLEANUP_INTERVAL || '300000'), // 5 minutes
    containerTtl: parseInt(process.env.CONTAINER_TTL || '3600000'), // 1 hour
    maxContainerAge: parseInt(process.env.MAX_CONTAINER_AGE || '86400000'), // 24 hours
  },

  // Storage configuration
  storage: {
    type: process.env.STORAGE_TYPE || 'local', // local, s3, gcs
    basePath: process.env.STORAGE_BASE_PATH || '/tmp/devagent-execution',
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '10485760'), // 10MB
    allowedExtensions: (process.env.ALLOWED_EXTENSIONS || '.js,.ts,.py,.java,.go,.rs,.cpp,.c,.h,.cs,.php,.rb,.sh,.sql,.json,.xml,.yaml,.yml,.md,.txt').split(','),
    
    // S3 configuration (if using S3)
    s3: {
      bucket: process.env.S3_BUCKET || '',
      region: process.env.S3_REGION || 'us-east-1',
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    },
  },

  // Monitoring configuration
  monitoring: {
    enableMetrics: process.env.ENABLE_METRICS !== 'false',
    metricsInterval: parseInt(process.env.METRICS_INTERVAL || '30000'), // 30 seconds
    enableHealthChecks: process.env.ENABLE_HEALTH_CHECKS !== 'false',
    healthCheckInterval: parseInt(process.env.HEALTH_CHECK_INTERVAL || '60000'), // 1 minute
  },

  // Logging configuration
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    enableFileLogging: process.env.ENABLE_FILE_LOGGING === 'true',
    logDirectory: process.env.LOG_DIRECTORY || './logs',
    maxLogFiles: parseInt(process.env.MAX_LOG_FILES || '10'),
    maxLogSize: process.env.MAX_LOG_SIZE || '10m',
  },

  // External service URLs
  urls: {
    agentOrchestration: process.env.AGENT_ORCHESTRATION_URL || 'http://localhost:8003',
    projectManagement: process.env.PROJECT_MANAGEMENT_URL || 'http://localhost:8002',
    userManagement: process.env.USER_MANAGEMENT_URL || 'http://localhost:8001',
    apiGateway: process.env.API_GATEWAY_URL || 'http://localhost:8000',
    frontend: process.env.FRONTEND_URL || 'http://localhost:3000',
  },

  // WebSocket configuration
  websocket: {
    enabled: process.env.WEBSOCKET_ENABLED !== 'false',
    port: parseInt(process.env.WEBSOCKET_PORT || '8104'),
    path: process.env.WEBSOCKET_PATH || '/ws',
    heartbeatInterval: parseInt(process.env.WEBSOCKET_HEARTBEAT_INTERVAL || '30000'),
    maxConnections: parseInt(process.env.WEBSOCKET_MAX_CONNECTIONS || '1000'),
  },

  // Rate limiting
  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'), // 15 minutes
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100'),
    skipSuccessfulRequests: process.env.RATE_LIMIT_SKIP_SUCCESSFUL === 'true',
  },
};