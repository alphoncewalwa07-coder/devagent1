import { Request, Response, NextFunction } from 'express';
import { JwtService, createErrorResponse, logSecurity } from '@devagent/shared';
import { config } from '../config';

interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    tenantId: string;
    role: string;
    email: string;
  };
  skipAuth?: boolean;
}

const jwtService = new JwtService(config.jwt.secret, config.jwt.expiresIn);

export const authenticate = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    // Skip authentication if explicitly requested (e.g., health check)
    if (req.skipAuth) {
      return next();
    }

    const authHeader = req.headers.authorization || req.headers['x-user-id'];
    
    if (!authHeader) {
      return res.status(401).json(
        createErrorResponse('Access token is required', 'Authentication failed')
      );
    }

    let userId: string;
    let tenantId: string;
    let role: string;
    let email: string;

    // Check if it's a JWT token or forwarded headers from API Gateway
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      
      if (!token) {
        return res.status(401).json(
          createErrorResponse('Access token is required', 'Authentication failed')
        );
      }

      // Verify JWT token
      const payload = jwtService.verifyToken(token);
      
      // Check if token is expired
      if (jwtService.isTokenExpired(token)) {
        logSecurity('Expired token used', {
          userId: payload.userId,
          ip: req.ip,
          userAgent: req.get('User-Agent')
        });
        
        return res.status(401).json(
          createErrorResponse('Token has expired', 'Authentication failed')
        );
      }

      userId = payload.userId;
      tenantId = payload.tenantId;
      role = payload.role;
      email = payload.email;
    } else {
      // Headers forwarded from API Gateway
      userId = req.headers['x-user-id'] as string;
      tenantId = req.headers['x-tenant-id'] as string;
      role = req.headers['x-user-role'] as string;
      email = req.headers['x-user-email'] as string;

      if (!userId || !tenantId || !role) {
        return res.status(401).json(
          createErrorResponse('Invalid authentication headers', 'Authentication failed')
        );
      }
    }

    // Attach user info to request
    req.user = {
      userId,
      tenantId,
      role,
      email
    };

    next();
  } catch (error) {
    logSecurity('Token verification failed', {
      error: (error as Error).message,
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });
    
    return res.status(401).json(
      createErrorResponse('Invalid token', 'Authentication failed')
    );
  }
};

export const authorize = (roles: string[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json(
        createErrorResponse('Authentication required', 'Authorization failed')
      );
    }

    if (!roles.includes(req.user.role)) {
      logSecurity('Insufficient permissions', {
        userId: req.user.userId,
        requiredRoles: roles,
        userRole: req.user.role,
        path: req.path
      });
      
      return res.status(403).json(
        createErrorResponse('Insufficient permissions', 'Authorization failed')
      );
    }

    next();
  };
};

export const rateLimitByUser = () => {
  const userRequests = new Map<string, { count: number; resetTime: number }>();
  const windowMs = config.rateLimit.windowMs;
  const maxRequests = config.rateLimit.maxRequests;

  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return next();
    }

    const userId = req.user.userId;
    const now = Date.now();
    const userLimit = userRequests.get(userId);

    if (!userLimit || now > userLimit.resetTime) {
      // Reset or initialize user limit
      userRequests.set(userId, {
        count: 1,
        resetTime: now + windowMs
      });
      return next();
    }

    if (userLimit.count >= maxRequests) {
      logSecurity('Rate limit exceeded', {
        userId,
        count: userLimit.count,
        maxRequests,
        ip: req.ip
      });

      return res.status(429).json(
        createErrorResponse('Rate limit exceeded', 'Too many requests')
      );
    }

    userLimit.count++;
    next();
  };
};