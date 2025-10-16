import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { config } from './config';
import { DatabaseConnection, RedisConnection, logger, requestLogger } from '@devagent/shared';
import { UserRepository } from './models/User';
import { TenantRepository } from './models/Tenant';
import { AuthService } from './services/AuthService';
import { EmailService } from './services/EmailService';
import { TwoFactorService } from './services/TwoFactorService';
import { AuthController } from './controllers/AuthController';
import { UserController } from './controllers/UserController';
import { TenantController } from './controllers/TenantController';
import { createAuthRoutes } from './routes/auth';
import { createUserRoutes } from './routes/users';
import { createTenantRoutes } from './routes/tenants';

// Load environment variables
dotenv.config();

class UserManagementService {
  private app: express.Application;
  private server: any;
  private database: DatabaseConnection;
  private redis: RedisConnection;
  
  // Repositories
  private userRepository: UserRepository;
  private tenantRepository: TenantRepository;
  
  // Services
  private authService: AuthService;
  private emailService: EmailService;
  private twoFactorService: TwoFactorService;
  
  // Controllers
  private authController: AuthController;
  private userController: UserController;
  private tenantController: TenantController;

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
    this.userRepository = new UserRepository(this.database);
    this.tenantRepository = new TenantRepository(this.database);
  }

  private initializeServices(): void {
    this.emailService = new EmailService();
    this.twoFactorService = new TwoFactorService();
    this.authService = new AuthService(
      this.userRepository,
      this.tenantRepository,
      this.emailService,
      this.twoFactorService
    );
  }

  private initializeControllers(): void {
    this.authController = new AuthController(
      this.authService,
      this.twoFactorService,
      this.userRepository
    );
    this.userController = new UserController(this.userRepository);
    this.tenantController = new TenantController(
      this.tenantRepository,
      this.userRepository
    );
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
    this.app.use(requestLogger('user-management'));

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
        service: 'user-management',
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        version: process.env.npm_package_version || '1.0.0'
      });
    });

    // API routes
    this.app.use('/auth', createAuthRoutes(this.authController));
    this.app.use('/users', createUserRoutes(this.userController));
    this.app.use('/tenants', createTenantRoutes(this.tenantController));

    // API documentation
    this.app.get('/docs', (req, res) => {
      res.json({
        service: 'User Management Service',
        version: '1.0.0',
        endpoints: {
          authentication: {
            'POST /auth/register': 'User registration',
            'POST /auth/login': 'User login',
            'POST /auth/refresh': 'Refresh token',
            'POST /auth/logout': 'User logout',
            'GET /auth/verify-email': 'Verify email address',
            'POST /auth/forgot-password': 'Request password reset',
            'POST /auth/reset-password': 'Reset password',
            'POST /auth/change-password': 'Change password (authenticated)',
            'GET /auth/profile': 'Get user profile (authenticated)'
          },
          twoFactor: {
            'POST /auth/2fa/setup': 'Setup two-factor authentication',
            'POST /auth/2fa/enable': 'Enable two-factor authentication',
            'POST /auth/2fa/disable': 'Disable two-factor authentication'
          },
          users: {
            'GET /users/profile': 'Get current user profile',
            'PUT /users/profile': 'Update current user profile',
            'GET /users': 'List users (admin only)',
            'GET /users/:id': 'Get user by ID (admin only)',
            'PUT /users/:id': 'Update user (admin only)',
            'DELETE /users/:id': 'Delete user (admin only)',
            'POST /users/:id/activate': 'Activate user (admin only)',
            'POST /users/:id/deactivate': 'Deactivate user (admin only)'
          },
          tenants: {
            'GET /tenants': 'List tenants (admin only)',
            'POST /tenants': 'Create tenant (admin only)',
            'GET /tenants/:id': 'Get tenant by ID (admin only)',
            'PUT /tenants/:id': 'Update tenant (admin only)',
            'DELETE /tenants/:id': 'Delete tenant (admin only)',
            'GET /tenants/:id/stats': 'Get tenant statistics (admin only)',
            'GET /tenants/:id/users': 'Get tenant users (admin only)'
          }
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
      logger.error('User Management Service Error:', {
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

      // Start the server
      this.server = this.app.listen(config.port, config.host, () => {
        logger.info(`User Management Service started on ${config.host}:${config.port}`, {
          environment: config.env,
          database: config.database.database,
          redis: `${config.redis.host}:${config.redis.port}`
        });
      });

      // Graceful shutdown
      this.setupGracefulShutdown();

    } catch (error) {
      logger.error('Failed to start User Management Service', error);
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
    logger.info('Stopping User Management Service...');
    
    try {
      if (this.server) {
        this.server.close();
      }
      
      await this.redis.disconnect();
      await this.database.close();
      
      logger.info('User Management Service stopped successfully');
    } catch (error) {
      logger.error('Error stopping User Management Service', error);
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
const userManagementService = new UserManagementService();

if (require.main === module) {
  userManagementService.start().catch((error) => {
    logger.error('Failed to start User Management Service', error);
    process.exit(1);
  });
}

export default userManagementService;