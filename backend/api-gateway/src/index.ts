import express from 'express';
import { createServer } from 'http';
import dotenv from 'dotenv';
import { config } from './config';
import { WebSocketService } from './services/websocket';
import {
  securityMiddleware,
  corsMiddleware,
  bodyParsingMiddleware,
  compressionMiddleware,
  loggingMiddleware,
  requestContextMiddleware,
  errorHandlingMiddleware,
  notFoundMiddleware,
  healthCheckMiddleware,
  gracefulShutdownMiddleware,
  validateContentType,
  requestSizeLimit
} from './middleware';
import routes from './routes';
import { logger, RedisConnection, DatabaseConnection } from '@devagent/shared';

// Load environment variables
dotenv.config();

class ApiGateway {
  private app: express.Application;
  private server: any;
  private websocketService: WebSocketService;
  private redis: RedisConnection;
  private database: DatabaseConnection;

  constructor() {
    this.app = express();
    this.server = createServer(this.app);
    
    // Initialize connections
    this.redis = new RedisConnection(config.redis);
    this.database = new DatabaseConnection(config.database);
    
    // Initialize WebSocket service
    this.websocketService = new WebSocketService(this.server);
    
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
  }

  private setupMiddleware(): void {
    // Security middleware
    this.app.use(securityMiddleware);
    
    // CORS middleware
    this.app.use(corsMiddleware);
    
    // Request context middleware
    this.app.use(requestContextMiddleware);
    
    // Body parsing middleware
    this.app.use(bodyParsingMiddleware);
    
    // Content type validation
    this.app.use(validateContentType);
    
    // Request size limit
    this.app.use(requestSizeLimit('10mb'));
    
    // Compression middleware
    this.app.use(compressionMiddleware);
    
    // Logging middleware
    this.app.use(loggingMiddleware);
  }

  private setupRoutes(): void {
    // Health check endpoint
    this.app.get('/health', healthCheckMiddleware);
    
    // API routes
    this.app.use('/', routes);
  }

  private setupErrorHandling(): void {
    // 404 handler
    this.app.use(notFoundMiddleware);
    
    // Error handling middleware
    this.app.use(errorHandlingMiddleware);
  }

  public async start(): Promise<void> {
    try {
      // Connect to Redis
      await this.redis.connect();
      logger.info('Connected to Redis');

      // Test database connection
      const dbHealthy = await this.database.healthCheck();
      if (!dbHealthy) {
        throw new Error('Database connection failed');
      }
      logger.info('Connected to Database');

      // Start the server
      this.server.listen(config.port, config.host, () => {
        logger.info(`API Gateway started on ${config.host}:${config.port}`, {
          environment: config.env,
          cors: config.cors.origin,
          services: Object.keys(config.services)
        });
      });

      // Setup graceful shutdown
      gracefulShutdownMiddleware(this.server);

      // Log startup information
      this.logStartupInfo();

    } catch (error) {
      logger.error('Failed to start API Gateway', error);
      process.exit(1);
    }
  }

  private logStartupInfo(): void {
    logger.info('DevAgent API Gateway Configuration', {
      port: config.port,
      host: config.host,
      environment: config.env,
      cors: config.cors,
      rateLimit: config.rateLimit,
      services: config.services,
      security: {
        bcryptRounds: config.security.bcryptRounds,
        sessionTimeout: config.security.sessionTimeout,
        maxLoginAttempts: config.security.maxLoginAttempts
      }
    });
  }

  public async stop(): Promise<void> {
    logger.info('Stopping API Gateway...');
    
    try {
      // Close WebSocket service
      await this.websocketService.close();
      
      // Close Redis connection
      await this.redis.disconnect();
      
      // Close database connection
      await this.database.close();
      
      // Close HTTP server
      this.server.close();
      
      logger.info('API Gateway stopped successfully');
    } catch (error) {
      logger.error('Error stopping API Gateway', error);
    }
  }

  public getApp(): express.Application {
    return this.app;
  }

  public getWebSocketService(): WebSocketService {
    return this.websocketService;
  }
}

// Create and start the API Gateway
const apiGateway = new ApiGateway();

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

// Start the server
if (require.main === module) {
  apiGateway.start().catch((error) => {
    logger.error('Failed to start API Gateway', error);
    process.exit(1);
  });
}

export default apiGateway;