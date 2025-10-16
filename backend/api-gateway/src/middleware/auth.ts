import { Request, Response, NextFunction } from 'express';
import { JwtService, createErrorResponse, logSecurity } from '@devagent/shared';
import { config } from '../config';

interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    tenantId: string;
    role: string;
  };
}

const jwtService = new JwtService(config.jwt.secret, config.jwt.expiresIn);

export const authenticate = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      logSecurity('Missing or invalid authorization header', {
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        path: req.path
      });
      
      return res.status(401).json(
        createErrorResponse('Access token is required', 'Authentication failed')
      );
    }

    const token = authHeader.substring(7); // Remove 'Bearer ' prefix
    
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

    // Attach user info to request
    req.user = {
      userId: payload.userId,
      tenantId: payload.tenantId,
      role: payload.role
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

export const optionalAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    
    try {
      const payload = jwtService.verifyToken(token);
      
      if (!jwtService.isTokenExpired(token)) {
        req.user = {
          userId: payload.userId,
          tenantId: payload.tenantId,
          role: payload.role
        };
      }
    } catch (error) {
      // Ignore authentication errors for optional auth
    }
  }
  
  next();
};

export const tenantIsolation = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    return res.status(401).json(
      createErrorResponse('Authentication required', 'Tenant isolation failed')
    );
  }

  // Add tenant ID to request headers for downstream services
  req.headers['x-tenant-id'] = req.user.tenantId;
  req.headers['x-user-id'] = req.user.userId;
  req.headers['x-user-role'] = req.user.role;

  next();
};

export const refreshToken = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json(
        createErrorResponse('Access token is required', 'Token refresh failed')
      );
    }

    const token = authHeader.substring(7);
    const newToken = jwtService.refreshToken(token);
    
    res.setHeader('X-New-Token', newToken);
    next();
  } catch (error) {
    return res.status(401).json(
      createErrorResponse('Invalid token', 'Token refresh failed')
    );
  }
};