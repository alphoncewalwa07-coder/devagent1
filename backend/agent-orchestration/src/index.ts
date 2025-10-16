import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import cron from 'node-cron';
import { config } from './config';
import { DatabaseConnection, RedisConnection, logger, requestLogger } from '@devagent/shared';
import { AgentRepository } from './models/Agent';
import { TaskRepository } from './models/Task';
import { AgentService } from './services/AgentService';
import { TaskService } from './services/TaskService';
import { QueueService } from './services/QueueService';
import { AIService } from './services/AIService';
import { AgentController } from './controllers/AgentController';
import { TaskController } from './controllers/TaskController';
import { createAgentRoutes } from './routes/agents';
import { createTaskRoutes } from './routes/tasks';

// Load environment variables
dotenv.config();

class AgentOrchestrationService {
  private app: express.Application;
  private server: any;
  private database: DatabaseConnection;
  private redis: RedisConnection;
  
  // Repositories
  private agentRepository: AgentRepository;
  private taskRepository: TaskRepository;
  
  // Services
  private agentService: AgentService;
  private taskService: TaskService;
  private queueService: QueueService;
  private aiService: AIService;
  
  // Controllers
  private agentController: AgentController;
  private taskController: TaskController;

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
    this.setupCronJobs();
  }

  private initializeRepositories(): void {
    this.agentRepository = new AgentRepository(this.database);
    this.taskRepository = new TaskRepository(this.database);
  }

  private initializeServices(): void {
    this.queueService = new QueueService();
    this.aiService = new AIService();
    this.agentService = new AgentService(this.agentRepository, this.taskRepository);
    this.taskService = new TaskService(
      this.taskRepository,
      this.agentRepository,
      this.queueService,
      this.aiService
    );
  }

  private initializeControllers(): void {
    this.agentController = new AgentController(this.agentService);
    this.taskController = new TaskController(this.taskService);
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
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Compression middleware
    this.app.use(compression());

    // Logging middleware
    this.app.use(morgan('combined', {
      skip: (req, res) => res.statusCode < 400,
    }));
    this.app.use(requestLogger('agent-orchestration'));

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
        service: 'agent-orchestration',
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        version: process.env.npm_package_version || '1.0.0',
        ai: {
          providers: this.aiService.getAvailableProviders(),
          defaultProvider: config.ai.defaultProvider
        },
        queue: {
          maxConcurrentTasks: config.agent.maxConcurrentTasks,
          taskTimeout: config.agent.taskTimeout
        }
      });
    });

    // API routes
    this.app.use('/agents', createAgentRoutes(this.agentController));
    this.app.use('/tasks', createTaskRoutes(this.taskController));

    // Queue management endpoints
    this.app.get('/queue/stats', async (req, res) => {
      try {
        const stats = await this.queueService.getQueueStats();
        res.json({ success: true, data: stats });
      } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to get queue stats' });
      }
    });

    // API documentation
    this.app.get('/docs', (req, res) => {
      res.json({
        service: 'Agent Orchestration Service',
        version: '1.0.0',
        endpoints: {
          agents: {
            'GET /agents': 'List agents with filtering and pagination',
            'POST /agents': 'Create a new AI agent',
            'GET /agents/stats': 'Get agent statistics for tenant',
            'GET /agents/available': 'Find available agent for task type',
            'GET /agents/:id': 'Get agent by ID',
            'PUT /agents/:id': 'Update agent configuration',
            'DELETE /agents/:id': 'Delete agent',
            'POST /agents/:id/assign': 'Assign task to agent',
            'POST /agents/:id/unassign': 'Unassign task from agent',
            'POST /agents/:id/heartbeat': 'Send agent heartbeat',
            'GET /agents/:id/performance': 'Get agent performance metrics'
          },
          tasks: {
            'GET /tasks': 'List tasks with filtering and pagination',
            'POST /tasks': 'Create a new task',
            'GET /tasks/stats': 'Get task statistics for tenant',
            'GET /tasks/overdue': 'Get overdue tasks',
            'POST /tasks/process-queue': 'Process task queue manually',
            'GET /tasks/:id': 'Get task by ID',
            'PUT /tasks/:id': 'Update task',
            'DELETE /tasks/:id': 'Delete task',
            'POST /tasks/:id/assign': 'Assign task to agent',
            'POST /tasks/:id/start': 'Start task execution',
            'POST /tasks/:id/complete': 'Mark task as completed',
            'POST /tasks/:id/fail': 'Mark task as failed',
            'POST /tasks/:id/cancel': 'Cancel task'
          },
          queue: {
            'GET /queue/stats': 'Get queue statistics'
          }
        },
        features: {
          multiTenant: 'Full multi-tenant support with data isolation',
          aiProviders: 'Support for multiple AI providers (OpenAI, Anthropic, GLM, Gemini)',
          taskQueue: 'Redis-based task queue with priority handling',
          agentManagement: 'Complete agent lifecycle management',
          realTimeMonitoring: 'Real-time agent and task monitoring',
          autoScaling: 'Automatic task distribution and agent scaling',
          performance: 'Performance tracking and optimization'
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
      logger.error('Agent Orchestration Service Error:', {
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

  private setupCronJobs(): void {
    // Process task queue every minute
    cron.schedule('* * * * *', async () => {
      try {
        await this.taskService.processTaskQueue();
      } catch (error) {
        logger.error('Error in task queue processing cron job', error);
      }
    });

    // Clean up completed/failed jobs every hour
    cron.schedule('0 * * * *', async () => {
      try {
        await this.queueService.cleanQueue('task', 3600000); // 1 hour
        await this.queueService.cleanQueue('processing', 3600000);
      } catch (error) {
        logger.error('Error in queue cleanup cron job', error);
      }
    });

    logger.info('Cron jobs scheduled');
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

      // Start the server
      this.server = this.app.listen(config.port, config.host, () => {
        logger.info(`Agent Orchestration Service started on ${config.host}:${config.port}`, {
          environment: config.env,
          database: config.database.database,
          redis: `${config.redis.host}:${config.redis.port}`,
          aiProviders: this.aiService.getAvailableProviders(),
          maxConcurrentTasks: config.agent.maxConcurrentTasks
        });
      });

      // Graceful shutdown
      this.setupGracefulShutdown();

    } catch (error) {
      logger.error('Failed to start Agent Orchestration Service', error);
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
            await this.queueService.close();
            await this.redis.disconnect();
            await this.database.close();
            logger.info('All connections closed.');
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
    logger.info('Stopping Agent Orchestration Service...');
    
    try {
      if (this.server) {
        this.server.close();
      }
      
      await this.queueService.close();
      await this.redis.disconnect();
      await this.database.close();
      
      logger.info('Agent Orchestration Service stopped successfully');
    } catch (error) {
      logger.error('Error stopping Agent Orchestration Service', error);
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
const agentOrchestrationService = new AgentOrchestrationService();

if (require.main === module) {
  agentOrchestrationService.start().catch((error) => {
    logger.error('Failed to start Agent Orchestration Service', error);
    process.exit(1);
  });
}

export default agentOrchestrationService;