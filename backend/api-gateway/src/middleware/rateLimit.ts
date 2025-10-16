import rateLimit from 'express-rate-limit';
import { RedisConnection, createErrorResponse } from '@devagent/shared';
import { config } from '../config';

// Redis-based rate limiter for distributed systems
class RedisRateLimiter {
  private redis: RedisConnection;

  constructor(redis: RedisConnection) {
    this.redis = redis;
  }

  async checkLimit(
    key: string,
    limit: number,
    windowMs: number
  ): Promise<{
    allowed: boolean;
    remaining: number;
    resetTime: number;
  }> {
    return this.redis.checkRateLimit(key, limit, Math.floor(windowMs / 1000));
  }
}

// Create Redis connection for rate limiting
const redisConnection = new RedisConnection(config.redis);
const redisRateLimiter = new RedisRateLimiter(redisConnection);

// General rate limiter
export const generalRateLimit = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  skipSuccessfulRequests: config.rateLimit.skipSuccessfulRequests,
  message: createErrorResponse(
    'Too many requests from this IP, please try again later',
    'Rate limit exceeded'
  ),
  standardHeaders: true,
  legacyHeaders: false,
});

// Authentication rate limiter (stricter)
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // limit each IP to 10 auth requests per windowMs
  skipSuccessfulRequests: false,
  message: createErrorResponse(
    'Too many authentication attempts, please try again later',
    'Authentication rate limit exceeded'
  ),
  standardHeaders: true,
  legacyHeaders: false,
});

// API rate limiter (per user)
export const apiRateLimit = async (req: any, res: any, next: any) => {
  try {
    const userId = req.user?.userId || req.ip;
    const key = `api_rate_limit:${userId}`;
    
    const result = await redisRateLimiter.checkLimit(
      key,
      1000, // 1000 requests per hour per user
      60 * 60 * 1000 // 1 hour
    );

    // Set rate limit headers
    res.set({
      'X-RateLimit-Limit': '1000',
      'X-RateLimit-Remaining': result.remaining.toString(),
      'X-RateLimit-Reset': new Date(result.resetTime).toISOString()
    });

    if (!result.allowed) {
      return res.status(429).json(
        createErrorResponse(
          'API rate limit exceeded',
          'Too many API requests'
        )
      );
    }

    next();
  } catch (error) {
    // If Redis is down, allow the request but log the error
    console.error('Rate limiting error:', error);
    next();
  }
};

// Execution rate limiter (very strict)
export const executionRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5, // limit each IP to 5 execution requests per minute
  skipSuccessfulRequests: false,
  message: createErrorResponse(
    'Too many code execution requests, please try again later',
    'Execution rate limit exceeded'
  ),
  standardHeaders: true,
  legacyHeaders: false,
});

// File operation rate limiter
export const fileRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // limit each IP to 100 file operations per minute
  skipSuccessfulRequests: true,
  message: createErrorResponse(
    'Too many file operations, please try again later',
    'File operation rate limit exceeded'
  ),
  standardHeaders: true,
  legacyHeaders: false,
});

// WebSocket connection rate limiter
export const websocketRateLimit = async (socket: any, next: any) => {
  try {
    const ip = socket.handshake.address;
    const key = `ws_rate_limit:${ip}`;
    
    const result = await redisRateLimiter.checkLimit(
      key,
      10, // 10 connections per minute per IP
      60 // 1 minute
    );

    if (!result.allowed) {
      const error = new Error('WebSocket connection rate limit exceeded');
      (error as any).data = { type: 'RATE_LIMIT_EXCEEDED' };
      return next(error);
    }

    next();
  } catch (error) {
    // If Redis is down, allow the connection but log the error
    console.error('WebSocket rate limiting error:', error);
    next();
  }
};

// Dynamic rate limiter based on user tier
export const dynamicRateLimit = (req: any, res: any, next: any) => {
  const userRole = req.user?.role || 'user';
  
  let maxRequests = 100; // default for regular users
  
  switch (userRole) {
    case 'admin':
      maxRequests = 10000;
      break;
    case 'developer':
      maxRequests = 1000;
      break;
    case 'user':
    default:
      maxRequests = 100;
      break;
  }

  const dynamicLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: maxRequests,
    skipSuccessfulRequests: config.rateLimit.skipSuccessfulRequests,
    message: createErrorResponse(
      `Too many requests. Your ${userRole} tier allows ${maxRequests} requests per ${config.rateLimit.windowMs / 60000} minutes`,
      'Rate limit exceeded'
    ),
    standardHeaders: true,
    legacyHeaders: false,
  });

  return dynamicLimiter(req, res, next);
};