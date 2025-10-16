import { Server as SocketIOServer } from 'socket.io';
import { Server as HttpServer } from 'http';
import { JwtService, RedisConnection, logger } from '@devagent/shared';
import { config } from '../config';
import { websocketRateLimit } from '../middleware/rateLimit';

interface AuthenticatedSocket extends Socket {
  userId?: string;
  tenantId?: string;
  role?: string;
}

export class WebSocketService {
  private io: SocketIOServer;
  private jwtService: JwtService;
  private redis: RedisConnection;
  private connectedUsers: Map<string, Set<string>> = new Map(); // userId -> socketIds

  constructor(server: HttpServer) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: config.cors.origin,
        credentials: config.cors.credentials,
        methods: ['GET', 'POST']
      },
      transports: ['websocket', 'polling'],
      pingTimeout: 60000,
      pingInterval: 25000
    });

    this.jwtService = new JwtService(config.jwt.secret, config.jwt.expiresIn);
    this.redis = new RedisConnection(config.redis);
    
    this.setupMiddleware();
    this.setupEventHandlers();
  }

  private setupMiddleware(): void {
    // Rate limiting middleware
    this.io.use(websocketRateLimit);

    // Authentication middleware
    this.io.use(async (socket: any, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
        
        if (!token) {
          return next(new Error('Authentication token required'));
        }

        const payload = this.jwtService.verifyToken(token);
        
        if (this.jwtService.isTokenExpired(token)) {
          return next(new Error('Token has expired'));
        }

        socket.userId = payload.userId;
        socket.tenantId = payload.tenantId;
        socket.role = payload.role;

        next();
      } catch (error) {
        next(new Error('Invalid authentication token'));
      }
    });

    // Tenant isolation middleware
    this.io.use((socket: any, next) => {
      if (!socket.tenantId) {
        return next(new Error('Tenant information required'));
      }
      next();
    });
  }

  private setupEventHandlers(): void {
    this.io.on('connection', (socket: AuthenticatedSocket) => {
      this.handleConnection(socket);
    });
  }

  private async handleConnection(socket: AuthenticatedSocket): Promise<void> {
    const { userId, tenantId, role } = socket;
    
    logger.info('WebSocket connection established', {
      socketId: socket.id,
      userId,
      tenantId,
      role
    });

    // Track connected user
    if (userId) {
      if (!this.connectedUsers.has(userId)) {
        this.connectedUsers.set(userId, new Set());
      }
      this.connectedUsers.get(userId)!.add(socket.id);
    }

    // Join tenant room for tenant-specific broadcasts
    if (tenantId) {
      socket.join(`tenant:${tenantId}`);
    }

    // Join user room for user-specific notifications
    if (userId) {
      socket.join(`user:${userId}`);
    }

    // Set up event handlers
    this.setupSocketEventHandlers(socket);

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      this.handleDisconnection(socket, reason);
    });

    // Send welcome message
    socket.emit('connected', {
      message: 'Connected to DevAgent',
      userId,
      tenantId,
      timestamp: new Date().toISOString()
    });
  }

  private setupSocketEventHandlers(socket: AuthenticatedSocket): void {
    const { userId, tenantId, role } = socket;

    // Agent status updates
    socket.on('agent:subscribe', (agentId: string) => {
      if (this.canAccessAgent(socket, agentId)) {
        socket.join(`agent:${agentId}`);
        logger.info('Subscribed to agent updates', { userId, agentId });
      } else {
        socket.emit('error', { message: 'Access denied to agent' });
      }
    });

    socket.on('agent:unsubscribe', (agentId: string) => {
      socket.leave(`agent:${agentId}`);
      logger.info('Unsubscribed from agent updates', { userId, agentId });
    });

    // Task updates
    socket.on('task:subscribe', (taskId: string) => {
      if (this.canAccessTask(socket, taskId)) {
        socket.join(`task:${taskId}`);
        logger.info('Subscribed to task updates', { userId, taskId });
      } else {
        socket.emit('error', { message: 'Access denied to task' });
      }
    });

    socket.on('task:unsubscribe', (taskId: string) => {
      socket.leave(`task:${taskId}`);
      logger.info('Unsubscribed from task updates', { userId, taskId });
    });

    // Project updates
    socket.on('project:subscribe', (projectId: string) => {
      if (this.canAccessProject(socket, projectId)) {
        socket.join(`project:${projectId}`);
        logger.info('Subscribed to project updates', { userId, projectId });
      } else {
        socket.emit('error', { message: 'Access denied to project' });
      }
    });

    socket.on('project:unsubscribe', (projectId: string) => {
      socket.leave(`project:${projectId}`);
      logger.info('Unsubscribed from project updates', { userId, projectId });
    });

    // Execution updates
    socket.on('execution:subscribe', (executionId: string) => {
      if (this.canAccessExecution(socket, executionId)) {
        socket.join(`execution:${executionId}`);
        logger.info('Subscribed to execution updates', { userId, executionId });
      } else {
        socket.emit('error', { message: 'Access denied to execution' });
      }
    });

    socket.on('execution:unsubscribe', (executionId: string) => {
      socket.leave(`execution:${executionId}`);
      logger.info('Unsubscribed from execution updates', { userId, executionId });
    });

    // File system updates
    socket.on('files:subscribe', (projectId: string) => {
      if (this.canAccessProject(socket, projectId)) {
        socket.join(`files:${projectId}`);
        logger.info('Subscribed to file updates', { userId, projectId });
      } else {
        socket.emit('error', { message: 'Access denied to project files' });
      }
    });

    socket.on('files:unsubscribe', (projectId: string) => {
      socket.leave(`files:${projectId}`);
      logger.info('Unsubscribed from file updates', { userId, projectId });
    });

    // Ping/Pong for connection health
    socket.on('ping', () => {
      socket.emit('pong', { timestamp: new Date().toISOString() });
    });

    // Error handling
    socket.on('error', (error) => {
      logger.error('WebSocket error', {
        socketId: socket.id,
        userId,
        error: error.message
      });
    });
  }

  private handleDisconnection(socket: AuthenticatedSocket, reason: string): void {
    const { userId, tenantId } = socket;
    
    logger.info('WebSocket disconnection', {
      socketId: socket.id,
      userId,
      tenantId,
      reason
    });

    // Remove from connected users tracking
    if (userId && this.connectedUsers.has(userId)) {
      const userSockets = this.connectedUsers.get(userId)!;
      userSockets.delete(socket.id);
      
      if (userSockets.size === 0) {
        this.connectedUsers.delete(userId);
      }
    }
  }

  // Permission checking methods (simplified - in production, check against database)
  private canAccessAgent(socket: AuthenticatedSocket, agentId: string): boolean {
    // TODO: Implement proper permission checking
    return socket.role === 'admin' || socket.role === 'developer';
  }

  private canAccessTask(socket: AuthenticatedSocket, taskId: string): boolean {
    // TODO: Implement proper permission checking
    return true; // For now, allow all authenticated users
  }

  private canAccessProject(socket: AuthenticatedSocket, projectId: string): boolean {
    // TODO: Implement proper permission checking
    return true; // For now, allow all authenticated users
  }

  private canAccessExecution(socket: AuthenticatedSocket, executionId: string): boolean {
    // TODO: Implement proper permission checking
    return socket.role === 'admin' || socket.role === 'developer';
  }

  // Broadcasting methods
  public broadcastToTenant(tenantId: string, event: string, data: any): void {
    this.io.to(`tenant:${tenantId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  public broadcastToUser(userId: string, event: string, data: any): void {
    this.io.to(`user:${userId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  public broadcastToAgent(agentId: string, event: string, data: any): void {
    this.io.to(`agent:${agentId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  public broadcastToTask(taskId: string, event: string, data: any): void {
    this.io.to(`task:${taskId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  public broadcastToProject(projectId: string, event: string, data: any): void {
    this.io.to(`project:${projectId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  public broadcastToExecution(executionId: string, event: string, data: any): void {
    this.io.to(`execution:${executionId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  public broadcastFileChange(projectId: string, event: string, data: any): void {
    this.io.to(`files:${projectId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
  }

  // Utility methods
  public getConnectedUsers(): string[] {
    return Array.from(this.connectedUsers.keys());
  }

  public isUserConnected(userId: string): boolean {
    return this.connectedUsers.has(userId);
  }

  public getUserSocketCount(userId: string): number {
    return this.connectedUsers.get(userId)?.size || 0;
  }

  public getTotalConnections(): number {
    return this.io.engine.clientsCount;
  }

  public async close(): Promise<void> {
    this.io.close();
    await this.redis.disconnect();
  }
}