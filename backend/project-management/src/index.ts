import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { config } from './config';
import { DatabaseConnection, RedisConnection, logger, requestLogger } from '@devagent/shared';
import { ProjectRepository } from './models/Project';
import { ProjectFileRepository } from './models/ProjectFile';
import { ProjectService } from './services/ProjectService';
import { FileService } from './services/FileService';
import { StorageService } from './services/StorageService';
import { TemplateService } from './services/TemplateService';
import { ProjectController } from './controllers/ProjectController';
import { FileController } from './controllers/FileController';
import { createProjectRoutes } from './routes/projects';
import { createFileRoutes } from './routes/files';

// Load environment variables
dotenv.config();

class ProjectManagementService {
  private app: express.Application;
  private server: any;
  private database: DatabaseConnection;
  private redis: RedisConnection;
  
  // Repositories
  private projectRepository: ProjectRepository;
  private fileRepository: ProjectFileRepository;
  
  // Services
  private projectService: ProjectService;
  private fileService: FileService;
  private storageService: StorageService;
  private templateService: TemplateService;
  
  // Controllers
  private projectController: ProjectController;
  private fileController: FileController;

  constructor() {
    this.app = express();
    
    // Initialize connections
    this.database = new DatabaseConnection(config.database);
    this.redis = new RedisConnection(config.redis);
    
    this.initializeRepositories();
    this.initializeServices();
    this.initializeControllers();
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
  }

  private initializeRepositories(): void {
    this.projectRepository = new ProjectRepository(this.database);
    this.fileRepository = new ProjectFileRepository(this.database);
  }

  private initializeServices(): void {
    this.storageService = new StorageService();
    this.templateService = new TemplateService();
    this.projectService = new ProjectService(
      this.projectRepository,
      this.fileRepository,
      this.storageService,
      this.templateService
    );
    this.fileService = new FileService(
      this.fileRepository,
      this.projectRepository,
      this.storageService
    );
  }

  private initializeControllers(): void {
    this.projectController = new ProjectController(
      this.projectService,
      this.templateService
    );
    this.fileController = new FileController(this.fileService);
  }

  private setupMiddleware(): void {
    // Security middleware
    this.app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'none'"],
        },
      },
    }));

    // CORS middleware
    this.app.use(cors({
      origin: config.urls.frontend,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: [
        'Origin',
        'X-Requested-With',
        'Content-Type',
        'Accept',
        'Authorization',
        'X-User-ID',
        'X-Tenant-ID',
        'X-User-Role',
        'X-User-Email'
      ]
    }));

    // Body parsing middleware
    this.app.use(express.json({ limit: '50mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '50mb' }));

    // Compression middleware
    this.app.use(compression());

    // Logging middleware
    this.app.use(morgan('combined', {
      skip: (req, res) => res.statusCode < 400,
    }));
    this.app.use(requestLogger('project-management'));

    // Request context middleware
    this.app.use((req: any, res, next) => {
      req.startTime = Date.now();
      res.on('finish', () => {
        const duration = Date.now() - req.startTime;
        res.set('X-Response-Time', `${duration}ms`);
      });
      next();
    });
  }

  private setupRoutes(): void {
    // Health check endpoint
    this.app.get('/health', (req, res) => {
      res.status(200).json({
        success: true,
        service: 'project-management',
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        version: process.env.npm_package_version || '1.0.0',
        storage: {
          type: config.storage.type,
          maxFileSize: config.storage.maxFileSize,
          allowedExtensions: config.storage.allowedExtensions.length
        }
      });
    });

    // API routes
    this.app.use('/projects', createProjectRoutes(this.projectController));
    this.app.use('/files', createFileRoutes(this.fileController));

    // API documentation
    this.app.get('/docs', (req, res) => {
      res.json({
        service: 'Project Management Service',
        version: '1.0.0',
        endpoints: {
          projects: {
            'GET /projects': 'List projects with filtering and pagination',
            'POST /projects': 'Create a new project',
            'GET /projects/stats': 'Get project statistics for tenant',
            'GET /projects/templates': 'List available project templates',
            'GET /projects/templates/:id': 'Get specific template details',
            'GET /projects/:id': 'Get project by ID',
            'PUT /projects/:id': 'Update project',
            'DELETE /projects/:id': 'Delete project (soft delete)',
            'POST /projects/:id/duplicate': 'Duplicate project with new name',
            'POST /projects/:id/archive': 'Archive project',
            'POST /projects/:id/restore': 'Restore archived project',
            'POST /projects/:id/collaborators': 'Add collaborator to project',
            'DELETE /projects/:id/collaborators/:collaboratorId': 'Remove collaborator from project'
          },
          files: {
            'POST /files': 'Create a new file or directory',
            'POST /files/upload': 'Upload multiple files',
            'GET /files/:id': 'Get file by ID',
            'PUT /files/:id': 'Update file content',
            'DELETE /files/:id': 'Delete file',
            'GET /files/:id/download': 'Download file',
            'POST /files/:id/move': 'Move file to new location',
            'POST /files/:id/copy': 'Copy file to new location',
            'GET /files/project/:projectId': 'List files in project',
            'GET /files/project/:projectId/tree': 'Get project file tree structure',
            'GET /files/project/:projectId/file': 'Get file by path in project',
            'GET /files/project/:projectId/search': 'Search files in project'
          }
        },
        features: {
          multiTenant: 'Full multi-tenant support with data isolation',
          templates: 'Pre-built project templates for common frameworks',
          fileManagement: 'Complete file CRUD operations with versioning',
          storage: 'Pluggable storage backends (local, S3, etc.)',
          collaboration: 'Project sharing and collaborator management',
          search: 'Full-text search across project files',
          validation: 'Comprehensive input validation and security checks'
        }
      });
    });
  }

  private setupErrorHandling(): void {
    // 404 handler
    this.app.use((req, res) => {
      res.status(404).json({
        success: false,
        error: 'Route not found',
        path: req.path,
        method: req.method,
        timestamp: new Date().toISOString()
      });
    });

    // Error handling middleware
    this.app.use((err: any, req: any, res: any, next: any) => {
      logger.error('Project Management Service Error:', {
        error: err.message,
        stack: err.stack,
        method: req.method,
        path: req.path,
        userId: req.user?.userId,
        tenantId: req.user?.tenantId
      });

      const isDevelopment = config.env === 'development';
      
      res.status(err.status || 500).json({
        success: false,
        error: isDevelopment ? err.message : 'Internal server error',
        timestamp: new Date().toISOString(),
        ...(isDevelopment && { stack: err.stack })
      });
    });
  }

  public async start(): Promise<void> {
    try {
      // Test database connection
      const dbHealthy = await this.database.healthCheck();
      if (!dbHealthy) {
        throw new Error('Database connection failed');
      }
      logger.info('Connected to Database');

      // Connect to Redis
      await this.redis.connect();
      logger.info('Connected to Redis');

      // Initialize storage directory if using local storage
      if (config.storage.type === 'local') {
        const fs = require('fs').promises;
        try {
          await fs.mkdir(config.storage.basePath, { recursive: true });
          logger.info('Storage directory initialized', { path: config.storage.basePath });
        } catch (error) {
          logger.warn('Failed to create storage directory', { path: config.storage.basePath, error });
        }
      }

      // Start the server
      this.server = this.app.listen(config.port, config.host, () => {
        logger.info(`Project Management Service started on ${config.host}:${config.port}`, {
          environment: config.env,
          database: config.database.database,
          redis: `${config.redis.host}:${config.redis.port}`,
          storage: config.storage.type,
          maxFileSize: config.storage.maxFileSize,
          maxProjects: config.project.maxProjects
        });
      });

      // Graceful shutdown
      this.setupGracefulShutdown();

    } catch (error) {
      logger.error('Failed to start Project Management Service', error);
      process.exit(1);
    }
  }

  private setupGracefulShutdown(): void {
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}. Starting graceful shutdown...`);
      
      if (this.server) {
        this.server.close(async () => {
          logger.info('HTTP server closed.');
          
          try {
            await this.redis.disconnect();
            await this.database.close();
            logger.info('Database and Redis connections closed.');
          } catch (error) {
            logger.error('Error closing connections:', error);
          }
          
          process.exit(0);
        });
      }

      // Force close after 30 seconds
      setTimeout(() => {
        logger.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
      }, 30000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }

  public async stop(): Promise<void> {
    logger.info('Stopping Project Management Service...');
    
    try {
      if (this.server) {
        this.server.close();
      }
      
      await this.redis.disconnect();
      await this.database.close();
      
      logger.info('Project Management Service stopped successfully');
    } catch (error) {
      logger.error('Error stopping Project Management Service', error);
    }
  }

  public getApp(): express.Application {
    return this.app;
  }
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception', error);
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection', { reason, promise });
  process.exit(1);
});

// Create and start the service
const projectManagementService = new ProjectManagementService();

if (require.main === module) {
  projectManagementService.start().catch((error) => {
    logger.error('Failed to start Project Management Service', error);
    process.exit(1);
  });
}

export default projectManagementService;