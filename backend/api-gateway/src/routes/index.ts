import { Router } from 'express';
import { authenticate, authorize, optionalAuth, tenantIsolation } from '../middleware/auth';
import { 
  generalRateLimit, 
  authRateLimit, 
  apiRateLimit, 
  executionRateLimit, 
  fileRateLimit,
  dynamicRateLimit 
} from '../middleware/rateLimit';
import {
  userServiceProxy,
  projectServiceProxy,
  agentServiceProxy,
  executionServiceProxy,
  fileServiceProxy,
  notificationServiceProxy,
  createHealthCheckProxy
} from '../middleware/proxy';
import { config } from '../config';

const router = Router();

// Health check routes
router.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'api-gateway',
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

// Service health checks
router.use('/health/users', createHealthCheckProxy('users', config.services.userManagement.url));
router.use('/health/projects', createHealthCheckProxy('projects', config.services.projectManagement.url));
router.use('/health/agents', createHealthCheckProxy('agents', config.services.agentOrchestration.url));
router.use('/health/execution', createHealthCheckProxy('execution', config.services.executionEngine.url));
router.use('/health/files', createHealthCheckProxy('files', config.services.fileManagement.url));
router.use('/health/notifications', createHealthCheckProxy('notifications', config.services.notificationService.url));

// Authentication routes (public)
router.use('/api/auth', authRateLimit, userServiceProxy);

// User management routes
router.use('/api/users', 
  generalRateLimit,
  authenticate,
  tenantIsolation,
  apiRateLimit,
  userServiceProxy
);

// Tenant management routes (admin only)
router.use('/api/tenants',
  generalRateLimit,
  authenticate,
  authorize(['admin']),
  apiRateLimit,
  userServiceProxy
);

// Project management routes
router.use('/api/projects',
  generalRateLimit,
  authenticate,
  tenantIsolation,
  dynamicRateLimit,
  projectServiceProxy
);

// Agent orchestration routes
router.use('/api/agents',
  generalRateLimit,
  authenticate,
  tenantIsolation,
  authorize(['admin', 'developer']),
  dynamicRateLimit,
  agentServiceProxy
);

// Task management routes
router.use('/api/tasks',
  generalRateLimit,
  authenticate,
  tenantIsolation,
  dynamicRateLimit,
  agentServiceProxy
);

// Code execution routes (restricted)
router.use('/api/execution',
  executionRateLimit,
  authenticate,
  tenantIsolation,
  authorize(['admin', 'developer']),
  executionServiceProxy
);

// File management routes
router.use('/api/files',
  fileRateLimit,
  authenticate,
  tenantIsolation,
  dynamicRateLimit,
  fileServiceProxy
);

// Notification routes
router.use('/api/notifications',
  generalRateLimit,
  authenticate,
  tenantIsolation,
  apiRateLimit,
  notificationServiceProxy
);

// Public routes (optional authentication)
router.use('/api/public',
  generalRateLimit,
  optionalAuth,
  // Add public service proxies here
);

// Admin routes (admin only)
router.use('/api/admin',
  generalRateLimit,
  authenticate,
  authorize(['admin']),
  apiRateLimit,
  // Add admin service proxies here
);

// WebSocket upgrade handling
router.get('/ws', (req, res) => {
  res.status(426).json({
    success: false,
    error: 'Upgrade Required',
    message: 'This endpoint requires WebSocket connection'
  });
});

// API documentation route
router.get('/api/docs', (req, res) => {
  res.json({
    success: true,
    message: 'DevAgent API Documentation',
    version: '1.0.0',
    endpoints: {
      authentication: {
        'POST /api/auth/login': 'User login',
        'POST /api/auth/register': 'User registration',
        'POST /api/auth/refresh': 'Refresh token',
        'POST /api/auth/logout': 'User logout'
      },
      users: {
        'GET /api/users/profile': 'Get user profile',
        'PUT /api/users/profile': 'Update user profile',
        'GET /api/users': 'List users (admin)',
        'DELETE /api/users/:id': 'Delete user (admin)'
      },
      tenants: {
        'GET /api/tenants': 'List tenants (admin)',
        'POST /api/tenants': 'Create tenant (admin)',
        'PUT /api/tenants/:id': 'Update tenant (admin)',
        'DELETE /api/tenants/:id': 'Delete tenant (admin)'
      },
      projects: {
        'GET /api/projects': 'List projects',
        'POST /api/projects': 'Create project',
        'GET /api/projects/:id': 'Get project',
        'PUT /api/projects/:id': 'Update project',
        'DELETE /api/projects/:id': 'Delete project'
      },
      agents: {
        'GET /api/agents': 'List agents',
        'POST /api/agents': 'Create agent',
        'GET /api/agents/:id': 'Get agent',
        'PUT /api/agents/:id': 'Update agent',
        'DELETE /api/agents/:id': 'Delete agent'
      },
      tasks: {
        'GET /api/tasks': 'List tasks',
        'POST /api/tasks': 'Create task',
        'GET /api/tasks/:id': 'Get task',
        'PUT /api/tasks/:id': 'Update task',
        'DELETE /api/tasks/:id': 'Delete task'
      },
      execution: {
        'POST /api/execution/run': 'Execute code',
        'GET /api/execution/:id': 'Get execution status',
        'DELETE /api/execution/:id': 'Stop execution'
      },
      files: {
        'GET /api/files': 'List files',
        'POST /api/files': 'Create/upload file',
        'GET /api/files/:path': 'Get file content',
        'PUT /api/files/:path': 'Update file',
        'DELETE /api/files/:path': 'Delete file'
      },
      notifications: {
        'GET /api/notifications': 'List notifications',
        'PUT /api/notifications/:id/read': 'Mark as read',
        'DELETE /api/notifications/:id': 'Delete notification'
      }
    },
    websocket: {
      endpoint: '/ws',
      events: [
        'agent:status',
        'task:update',
        'execution:output',
        'file:change',
        'notification:new'
      ]
    }
  });
});

export default router;