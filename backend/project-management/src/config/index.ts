import dotenv from 'dotenv';

dotenv.config();

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PROJECT_SERVICE_PORT || '8002', 10),
  host: process.env.PROJECT_SERVICE_HOST || '0.0.0.0',
  
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'devagent',
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'password',
    ssl: process.env.DB_SSL === 'true'
  },
  
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || '',
    db: parseInt(process.env.REDIS_DB || '0', 10)
  },
  
  jwt: {
    secret: process.env.JWT_SECRET || 'your-secret-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h'
  },
  
  storage: {
    type: process.env.STORAGE_TYPE || 'local', // 'local' | 's3' | 'gcs'
    basePath: process.env.STORAGE_BASE_PATH || './storage',
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '104857600', 10), // 100MB
    allowedExtensions: (process.env.ALLOWED_EXTENSIONS || '.js,.ts,.py,.java,.cpp,.c,.html,.css,.json,.md,.txt,.yml,.yaml,.xml,.sql,.sh,.bat,.ps1,.dockerfile,.gitignore,.env').split(','),
    s3: {
      bucket: process.env.S3_BUCKET || '',
      region: process.env.S3_REGION || 'us-east-1',
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || ''
    }
  },
  
  project: {
    maxProjects: parseInt(process.env.MAX_PROJECTS_PER_TENANT || '100', 10),
    maxFilesPerProject: parseInt(process.env.MAX_FILES_PER_PROJECT || '10000', 10),
    maxProjectSize: parseInt(process.env.MAX_PROJECT_SIZE || '1073741824', 10), // 1GB
    defaultTemplate: process.env.DEFAULT_PROJECT_TEMPLATE || 'blank',
    backupRetention: parseInt(process.env.BACKUP_RETENTION_DAYS || '30', 10)
  },
  
  urls: {
    frontend: process.env.FRONTEND_URL || 'http://localhost:3000',
    api: process.env.API_URL || 'http://localhost:8000'
  }
};