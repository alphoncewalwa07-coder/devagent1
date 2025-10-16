import { createProxyMiddleware, Options } from 'http-proxy-middleware';
import { Request, Response } from 'express';
import { config } from '../config';
import { logger } from '@devagent/shared';

interface ProxyConfig extends Options {
  serviceName: string;
}

// Create proxy middleware for each microservice
const createServiceProxy = (serviceName: string, serviceConfig: any): ProxyConfig => {
  return {
    serviceName,
    target: serviceConfig.url,
    changeOrigin: true,
    timeout: serviceConfig.timeout,
    pathRewrite: {
      [`^/api/${serviceName}`]: '', // Remove service prefix from path
    },
    onError: (err: Error, req: Request, res: Response) => {
      logger.error(`Proxy error for ${serviceName}`, {
        error: err.message,
        url: req.url,
        method: req.method,
        target: serviceConfig.url
      });
      
      res.status(503).json({
        success: false,
        error: `Service ${serviceName} is currently unavailable`,
        message: 'Please try again later'
      });
    },
    onProxyReq: (proxyReq, req: any, res) => {
      // Add correlation ID for request tracing
      const correlationId = req.headers['x-correlation-id'] || 
        `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      
      proxyReq.setHeader('x-correlation-id', correlationId);
      
      // Forward user context to downstream services
      if (req.user) {
        proxyReq.setHeader('x-user-id', req.user.userId);
        proxyReq.setHeader('x-tenant-id', req.user.tenantId);
        proxyReq.setHeader('x-user-role', req.user.role);
      }
      
      // Log the proxied request
      logger.info(`Proxying request to ${serviceName}`, {
        method: req.method,
        path: req.path,
        target: serviceConfig.url,
        correlationId,
        userId: req.user?.userId,
        tenantId: req.user?.tenantId
      });
    },
    onProxyRes: (proxyRes, req, res) => {
      // Add CORS headers
      proxyRes.headers['Access-Control-Allow-Origin'] = config.cors.origin.join(',');
      proxyRes.headers['Access-Control-Allow-Credentials'] = 'true';
      
      // Log the response
      logger.info(`Response from ${serviceName}`, {
        statusCode: proxyRes.statusCode,
        method: req.method,
        path: req.url,
        correlationId: req.headers['x-correlation-id']
      });
    }
  };
};

// Service proxy configurations
export const userServiceProxy = createProxyMiddleware(
  createServiceProxy('users', config.services.userManagement)
);

export const projectServiceProxy = createProxyMiddleware(
  createServiceProxy('projects', config.services.projectManagement)
);

export const agentServiceProxy = createProxyMiddleware(
  createServiceProxy('agents', config.services.agentOrchestration)
);

export const executionServiceProxy = createProxyMiddleware(
  createServiceProxy('execution', config.services.executionEngine)
);

export const fileServiceProxy = createProxyMiddleware(
  createServiceProxy('files', config.services.fileManagement)
);

export const notificationServiceProxy = createProxyMiddleware(
  createServiceProxy('notifications', config.services.notificationService)
);

// Health check proxy for all services
export const createHealthCheckProxy = (serviceName: string, serviceUrl: string) => {
  return createProxyMiddleware({
    target: serviceUrl,
    changeOrigin: true,
    pathRewrite: {
      [`^/health/${serviceName}`]: '/health',
    },
    timeout: 5000,
    onError: (err: Error, req: Request, res: Response) => {
      res.status(503).json({
        service: serviceName,
        status: 'unhealthy',
        error: err.message
      });
    }
  });
};

// Load balancer for multiple instances of the same service
export class ServiceLoadBalancer {
  private services: string[];
  private currentIndex: number = 0;

  constructor(services: string[]) {
    this.services = services;
  }

  getNextService(): string {
    const service = this.services[this.currentIndex];
    this.currentIndex = (this.currentIndex + 1) % this.services.length;
    return service;
  }

  removeService(service: string): void {
    const index = this.services.indexOf(service);
    if (index > -1) {
      this.services.splice(index, 1);
      if (this.currentIndex >= this.services.length) {
        this.currentIndex = 0;
      }
    }
  }

  addService(service: string): void {
    if (!this.services.includes(service)) {
      this.services.push(service);
    }
  }

  getHealthyServices(): string[] {
    return this.services;
  }
}

// Circuit breaker for service resilience
export class CircuitBreaker {
  private failures: number = 0;
  private lastFailureTime: number = 0;
  private state: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
  
  constructor(
    private threshold: number = 5,
    private timeout: number = 60000 // 1 minute
  ) {}

  async call<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'OPEN') {
      if (Date.now() - this.lastFailureTime > this.timeout) {
        this.state = 'HALF_OPEN';
      } else {
        throw new Error('Circuit breaker is OPEN');
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    this.state = 'CLOSED';
  }

  private onFailure(): void {
    this.failures++;
    this.lastFailureTime = Date.now();
    
    if (this.failures >= this.threshold) {
      this.state = 'OPEN';
    }
  }

  getState(): string {
    return this.state;
  }
}

// Service discovery and health monitoring
export class ServiceRegistry {
  private services: Map<string, { url: string; healthy: boolean; lastCheck: number }> = new Map();
  private healthCheckInterval: NodeJS.Timeout | null = null;

  constructor() {
    this.startHealthChecks();
  }

  registerService(name: string, url: string): void {
    this.services.set(name, {
      url,
      healthy: true,
      lastCheck: Date.now()
    });
  }

  unregisterService(name: string): void {
    this.services.delete(name);
  }

  getService(name: string): string | null {
    const service = this.services.get(name);
    return service && service.healthy ? service.url : null;
  }

  getAllServices(): Array<{ name: string; url: string; healthy: boolean }> {
    return Array.from(this.services.entries()).map(([name, service]) => ({
      name,
      url: service.url,
      healthy: service.healthy
    }));
  }

  private startHealthChecks(): void {
    this.healthCheckInterval = setInterval(async () => {
      for (const [name, service] of this.services.entries()) {
        try {
          const response = await fetch(`${service.url}/health`, {
            method: 'GET',
            timeout: 5000
          });
          
          service.healthy = response.ok;
          service.lastCheck = Date.now();
          
          if (!response.ok) {
            logger.warn(`Service ${name} health check failed`, {
              url: service.url,
              status: response.status
            });
          }
        } catch (error) {
          service.healthy = false;
          service.lastCheck = Date.now();
          
          logger.error(`Service ${name} health check error`, {
            url: service.url,
            error: (error as Error).message
          });
        }
      }
    }, 30000); // Check every 30 seconds
  }

  stop(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
    }
  }
}