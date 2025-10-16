import { getEnvVar, getEnvNumber, getEnvBoolean } from '@devagent/shared';

export const config = {
  port: getEnvNumber('USER_SERVICE_PORT', 8001),
  host: getEnvVar('USER_SERVICE_HOST', '0.0.0.0'),
  
  // Database Configuration
  database: {
    host: getEnvVar('DB_HOST', 'localhost'),
    port: getEnvNumber('DB_PORT', 5432),
    database: getEnvVar('DB_NAME', 'devagent'),
    username: getEnvVar('DB_USER', 'postgres'),
    password: getEnvVar('DB_PASSWORD', 'password'),
    ssl: getEnvBoolean('DB_SSL', false)
  },

  // Redis Configuration
  redis: {
    host: getEnvVar('REDIS_HOST', 'localhost'),
    port: getEnvNumber('REDIS_PORT', 6379),
    password: getEnvVar('REDIS_PASSWORD', ''),
    db: getEnvNumber('REDIS_DB', 0)
  },

  // JWT Configuration
  jwt: {
    secret: getEnvVar('JWT_SECRET', 'your-super-secret-jwt-key'),
    expiresIn: getEnvVar('JWT_EXPIRES_IN', '24h'),
    refreshExpiresIn: getEnvVar('JWT_REFRESH_EXPIRES_IN', '7d')
  },

  // Email Configuration
  email: {
    host: getEnvVar('SMTP_HOST', 'localhost'),
    port: getEnvNumber('SMTP_PORT', 587),
    secure: getEnvBoolean('SMTP_SECURE', false),
    user: getEnvVar('SMTP_USER', ''),
    password: getEnvVar('SMTP_PASSWORD', ''),
    from: getEnvVar('EMAIL_FROM', 'noreply@devagent.com')
  },

  // Security Configuration
  security: {
    bcryptRounds: getEnvNumber('BCRYPT_ROUNDS', 12),
    sessionTimeout: getEnvNumber('SESSION_TIMEOUT', 3600),
    maxLoginAttempts: getEnvNumber('MAX_LOGIN_ATTEMPTS', 5),
    lockoutDuration: getEnvNumber('LOCKOUT_DURATION', 900),
    passwordResetExpiry: getEnvNumber('PASSWORD_RESET_EXPIRY', 3600),
    emailVerificationExpiry: getEnvNumber('EMAIL_VERIFICATION_EXPIRY', 86400),
    twoFactorEnabled: getEnvBoolean('TWO_FACTOR_ENABLED', false)
  },

  // Tenant Configuration
  tenant: {
    defaultMaxProjects: getEnvNumber('DEFAULT_MAX_PROJECTS', 10),
    defaultMaxUsers: getEnvNumber('DEFAULT_MAX_USERS', 100),
    defaultFeatures: getEnvVar('DEFAULT_FEATURES', 'basic,projects,agents').split(',')
  },

  // Application URLs
  urls: {
    frontend: getEnvVar('FRONTEND_URL', 'http://localhost:3000'),
    api: getEnvVar('API_URL', 'http://localhost:8000')
  },

  // Environment
  env: getEnvVar('NODE_ENV', 'development'),
  isDevelopment: getEnvVar('NODE_ENV', 'development') === 'development',
  isProduction: getEnvVar('NODE_ENV', 'development') === 'production'
};