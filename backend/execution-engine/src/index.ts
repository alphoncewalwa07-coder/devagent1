import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { config } from './config';
import { logger, DatabaseConnection, errorHandler } from '@devagent/shared';
import { ExecutionSessionRepository } from './models/ExecutionSession';
import { ContainerService } from './services/ContainerService';
import { ExecutionService } from './services/ExecutionService';
import { WorkspaceService } from './services/WorkspaceService';
import { SecurityService } from './services/SecurityService';
import { ExecutionController } from './controllers/ExecutionController';
import { createExecutionRoutes } from './routes/execution';
import { runMigrations } from './database/migrations/run';
import * as fs from 'fs-extra';

class ExecutionEngineServer {
  private app: express.Application;
  private database: DatabaseConnection;
  private containerService: ContainerService;
  private workspaceService: WorkspaceService;
  private securityService: SecurityService;
  private executionService: ExecutionService;
  private executionController: ExecutionController;

  constructor() {
    this.app = express();
    this.database = new DatabaseConnection(config.database);
    this.setupServices();
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
  }

  private setupServices(): void {
    // Initialize services
    this.containerService = new ContainerService();
    this.workspaceService = new WorkspaceService();
    this.securityService = new SecurityService();

    // Initialize repositories
    const sessionRepository = new ExecutionSessionRepository(this.database);

    // Initialize execution service
    this.executionService = new ExecutionService(
      sessionRepository,
      this.containerService,
      this.workspaceService,
      this.securityService
    );

    // Initialize controllers
    this.executionController = new ExecutionController(this.executionService);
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
          connectSrc: ["'self'", "ws:", "wss:"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }));

    // CORS configuration
    this.app.use(cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl, etc.)
        if (!origin) return callback(null, true);
        
        const allowedOrigins = [
          config.urls.frontend,
          config.urls.apiGateway,
          'http://localhost:3000',
          'http://localhost:8000',
          'https://work-1-ddsrqtvzaanteafn.prod-runtime.all-hands.dev',
          'https://work-2-ddsrqtvzaanteafn.prod-runtime.all-hands.dev'
        ];
        
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-User-ID', 'X-Tenant-ID', 'X-User-Role', 'X-User-Email']
    }));

    // Compression and parsing
    this.app.use(compression());
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Logging
    if (config.env !== 'test') {
      this.app.use(morgan('combined', {
        stream: {
          write: (message: string) => {
            logger.info(message.trim());
          }
        }
      }));
    }

    // Request ID middleware
    this.app.use((req: any, res, next) => {
      req.id = Math.random().toString(36).substr(2, 9);
      res.setHeader('X-Request-ID', req.id);
      next();
    });

    // Health check endpoint (before auth)
    this.app.get('/health', (req, res) => {
      res.status(200).json({
        status: 'healthy',
        service: 'execution-engine',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        version: '1.0.0'
      });
    });
  }

  private setupRoutes(): void {
    // API routes
    this.app.use('/api/v1/execution', createExecutionRoutes(this.executionController));

    // Root endpoint
    this.app.get('/', (req, res) => {
      res.json({
        service: 'DevAgent Execution Engine',
        version: '1.0.0',
        status: 'running',
        timestamp: new Date().toISOString(),
        endpoints: {
          health: '/health',
          api: '/api/v1/execution'
        }
      });
    });

    // 404 handler
    this.app.use('*', (req, res) => {
      res.status(404).json({
        error: 'Not Found',
        message: `Route ${req.method} ${req.originalUrl} not found`,
        timestamp: new Date().toISOString()
      });
    });
  }

  private setupErrorHandling(): void {
    this.app.use(errorHandler);

    // Global error handlers
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught Exception:', error);
      this.gracefulShutdown('SIGTERM');
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
      this.gracefulShutdown('SIGTERM');
    });

    // Graceful shutdown handlers
    process.on('SIGTERM', () => this.gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => this.gracefulShutdown('SIGINT'));
  }

  private async gracefulShutdown(signal: string): Promise<void> {
    logger.info(`Received ${signal}. Starting graceful shutdown...`);

    try {
      // Stop accepting new connections
      if (this.server) {
        this.server.close(() => {
          logger.info('HTTP server closed');
        });
      }

      // Clean up active execution sessions
      logger.info('Cleaning up active execution sessions...');
      // This would terminate all active sessions gracefully

      // Close database connections
      if (this.database) {
        await this.database.disconnect();
        logger.info('Database connections closed');
      }

      logger.info('Graceful shutdown completed');
      process.exit(0);
    } catch (error) {
      logger.error('Error during graceful shutdown:', error);
      process.exit(1);
    }
  }

  private server: any;

  public async start(): Promise<void> {
    try {
      // Ensure storage directories exist
      await this.ensureStorageDirectories();

      // Run database migrations
      logger.info('Running database migrations...');
      await runMigrations();

      // Connect to database
      await this.database.connect();
      logger.info('Connected to database');

      // Start the server
      this.server = this.app.listen(config.port, config.host, () => {
        logger.info(`Execution Engine server started on ${config.host}:${config.port}`);
        logger.info(`Environment: ${config.env}`);
        logger.info(`Docker socket: ${config.docker.socketPath}`);
        logger.info(`Storage path: ${config.storage.basePath}`);
        
        if (config.env === 'development') {
          logger.info('API Documentation available at:');
          logger.info(`  - Health: http://${config.host}:${config.port}/health`);
          logger.info(`  - API: http://${config.host}:${config.port}/api/v1/execution`);
        }
      });

      // Setup execution service event listeners
      this.setupExecutionServiceEvents();

    } catch (error) {
      logger.error('Failed to start Execution Engine server:', error);
      process.exit(1);
    }
  }

  private async ensureStorageDirectories(): Promise<void> {
    const directories = [
      config.storage.basePath,
      `${config.storage.basePath}/workspaces`,
      `${config.storage.basePath}/temp`,
      `${config.storage.basePath}/archives`
    ];

    for (const dir of directories) {
      await fs.ensureDir(dir);
      logger.info(`Ensured directory exists: ${dir}`);
    }
  }

  private setupExecutionServiceEvents(): void {
    this.executionService.on('sessionCreated', (session) => {
      logger.info('Execution session created', {
        sessionId: session.id,
        language: session.language,
        userId: session.userId,
        tenantId: session.tenantId
      });
    });

    this.executionService.on('sessionInitialized', (session) => {
      logger.info('Execution session initialized', {
        sessionId: session.id,
        containerId: session.containerId
      });
    });

    this.executionService.on('codeExecuted', ({ session, request, result }) => {
      logger.info('Code executed', {
        sessionId: session.id,
        language: request.language,
        success: result.success,
        executionTime: result.executionTime,
        memoryUsed: result.memoryUsed
      });
    });

    this.executionService.on('executionFailed', ({ session, request, error }) => {
      logger.error('Code execution failed', {
        sessionId: session.id,
        language: request.language,
        error: error.message
      });
    });

    this.executionService.on('sessionTerminated', (session) => {
      logger.info('Execution session terminated', {
        sessionId: session.id,
        language: session.language
      });
    });

    this.workspaceService.on('fileChange', ({ workspaceId, event }) => {
      logger.debug('Workspace file change', {
        workspaceId,
        type: event.type,
        path: event.path
      });
    });
  }
}

// Start the server if this file is run directly
if (require.main === module) {
  const server = new ExecutionEngineServer();
  server.start().catch((error) => {
    logger.error('Failed to start server:', error);
    process.exit(1);
  });
}

export { ExecutionEngineServer };