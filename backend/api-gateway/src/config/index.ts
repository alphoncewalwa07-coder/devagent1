import { getEnvVar, getEnvNumber, getEnvBoolean } from '@devagent/shared';

export const config = {
  port: getEnvNumber('GATEWAY_PORT', 8000),
  host: getEnvVar('GATEWAY_HOST', '0.0.0.0'),
  
  // JWT Configuration
  jwt: {
    secret: getEnvVar('JWT_SECRET', 'your-super-secret-jwt-key'),
    expiresIn: getEnvVar('JWT_EXPIRES_IN', '24h')
  },

  // CORS Configuration
  cors: {
    origin: getEnvVar('CORS_ORIGIN', 'http://localhost:3000').split(','),
    credentials: getEnvBoolean('CORS_CREDENTIALS', true)
  },

  // Rate Limiting
  rateLimit: {
    windowMs: getEnvNumber('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000), // 15 minutes
    max: getEnvNumber('RATE_LIMIT_MAX', 100), // limit each IP to 100 requests per windowMs
    skipSuccessfulRequests: getEnvBoolean('RATE_LIMIT_SKIP_SUCCESS', false)
  },

  // Redis Configuration
  redis: {
    host: getEnvVar('REDIS_HOST', 'localhost'),
    port: getEnvNumber('REDIS_PORT', 6379),
    password: getEnvVar('REDIS_PASSWORD', ''),
    db: getEnvNumber('REDIS_DB', 0)
  },

  // Database Configuration
  database: {
    host: getEnvVar('DB_HOST', 'localhost'),
    port: getEnvNumber('DB_PORT', 5432),
    database: getEnvVar('DB_NAME', 'devagent'),
    username: getEnvVar('DB_USER', 'postgres'),
    password: getEnvVar('DB_PASSWORD', 'password'),
    ssl: getEnvBoolean('DB_SSL', false)
  },

  // Microservices Configuration
  services: {
    userManagement: {
      url: getEnvVar('USER_SERVICE_URL', 'http://localhost:8001'),
      timeout: getEnvNumber('USER_SERVICE_TIMEOUT', 5000)
    },
    projectManagement: {
      url: getEnvVar('PROJECT_SERVICE_URL', 'http://localhost:8002'),
      timeout: getEnvNumber('PROJECT_SERVICE_TIMEOUT', 5000)
    },
    agentOrchestration: {
      url: getEnvVar('AGENT_SERVICE_URL', 'http://localhost:8003'),
      timeout: getEnvNumber('AGENT_SERVICE_TIMEOUT', 10000)
    },
    executionEngine: {
      url: getEnvVar('EXECUTION_SERVICE_URL', 'http://localhost:8004'),
      timeout: getEnvNumber('EXECUTION_SERVICE_TIMEOUT', 30000)
    },
    fileManagement: {
      url: getEnvVar('FILE_SERVICE_URL', 'http://localhost:8005'),
      timeout: getEnvNumber('FILE_SERVICE_TIMEOUT', 5000)
    },
    notificationService: {
      url: getEnvVar('NOTIFICATION_SERVICE_URL', 'http://localhost:8006'),
      timeout: getEnvNumber('NOTIFICATION_SERVICE_TIMEOUT', 5000)
    }
  },

  // Security
  security: {
    bcryptRounds: getEnvNumber('BCRYPT_ROUNDS', 12),
    sessionTimeout: getEnvNumber('SESSION_TIMEOUT', 3600), // 1 hour
    maxLoginAttempts: getEnvNumber('MAX_LOGIN_ATTEMPTS', 5),
    lockoutDuration: getEnvNumber('LOCKOUT_DURATION', 900) // 15 minutes
  },

  // Logging
  logging: {
    level: getEnvVar('LOG_LEVEL', 'info'),
    format: getEnvVar('LOG_FORMAT', 'json')
  },

  // Environment
  env: getEnvVar('NODE_ENV', 'development'),
  isDevelopment: getEnvVar('NODE_ENV', 'development') === 'development',
  isProduction: getEnvVar('NODE_ENV', 'development') === 'production'
};