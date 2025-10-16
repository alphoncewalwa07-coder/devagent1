import Joi from 'joi';
import { UserRole, ProjectStatus, TaskType, TaskStatus, TaskPriority, AgentType } from '../types';

// User validation schemas
export const userRegistrationSchema = Joi.object({
  email: Joi.string().email().required(),
  username: Joi.string().alphanum().min(3).max(30).required(),
  password: Joi.string().min(8).required(),
  tenantId: Joi.string().uuid().optional()
});

export const userLoginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required()
});

export const userUpdateSchema = Joi.object({
  username: Joi.string().alphanum().min(3).max(30).optional(),
  email: Joi.string().email().optional(),
  role: Joi.string().valid(...Object.values(UserRole)).optional()
});

// Tenant validation schemas
export const tenantCreationSchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  domain: Joi.string().domain().required(),
  settings: Joi.object({
    maxProjects: Joi.number().integer().min(1).max(1000).default(10),
    maxUsers: Joi.number().integer().min(1).max(10000).default(100),
    features: Joi.array().items(Joi.string()).default([])
  }).default({})
});

export const tenantUpdateSchema = Joi.object({
  name: Joi.string().min(2).max(100).optional(),
  domain: Joi.string().domain().optional(),
  settings: Joi.object({
    maxProjects: Joi.number().integer().min(1).max(1000).optional(),
    maxUsers: Joi.number().integer().min(1).max(10000).optional(),
    features: Joi.array().items(Joi.string()).optional()
  }).optional()
});

// Project validation schemas
export const projectCreationSchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  description: Joi.string().max(500).optional(),
  settings: Joi.object({
    language: Joi.string().required(),
    framework: Joi.string().optional(),
    aiModel: Joi.string().default('gpt-4'),
    maxExecutionTime: Joi.number().integer().min(1).max(3600).default(300)
  }).required()
});

export const projectUpdateSchema = Joi.object({
  name: Joi.string().min(2).max(100).optional(),
  description: Joi.string().max(500).optional(),
  status: Joi.string().valid(...Object.values(ProjectStatus)).optional(),
  settings: Joi.object({
    language: Joi.string().optional(),
    framework: Joi.string().optional(),
    aiModel: Joi.string().optional(),
    maxExecutionTime: Joi.number().integer().min(1).max(3600).optional()
  }).optional()
});

// Task validation schemas
export const taskCreationSchema = Joi.object({
  title: Joi.string().min(2).max(200).required(),
  description: Joi.string().max(2000).required(),
  type: Joi.string().valid(...Object.values(TaskType)).required(),
  priority: Joi.string().valid(...Object.values(TaskPriority)).default(TaskPriority.MEDIUM),
  projectId: Joi.string().uuid().required(),
  assignedAgentId: Joi.string().uuid().optional()
});

export const taskUpdateSchema = Joi.object({
  title: Joi.string().min(2).max(200).optional(),
  description: Joi.string().max(2000).optional(),
  type: Joi.string().valid(...Object.values(TaskType)).optional(),
  status: Joi.string().valid(...Object.values(TaskStatus)).optional(),
  priority: Joi.string().valid(...Object.values(TaskPriority)).optional(),
  assignedAgentId: Joi.string().uuid().optional()
});

// Agent validation schemas
export const agentCreationSchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  type: Joi.string().valid(...Object.values(AgentType)).required(),
  projectId: Joi.string().uuid().required(),
  config: Joi.object({
    model: Joi.string().default('gpt-4'),
    temperature: Joi.number().min(0).max(2).default(0.7),
    maxTokens: Joi.number().integer().min(1).max(8000).default(2000),
    tools: Joi.array().items(Joi.string()).default([])
  }).default({})
});

export const agentUpdateSchema = Joi.object({
  name: Joi.string().min(2).max(100).optional(),
  config: Joi.object({
    model: Joi.string().optional(),
    temperature: Joi.number().min(0).max(2).optional(),
    maxTokens: Joi.number().integer().min(1).max(8000).optional(),
    tools: Joi.array().items(Joi.string()).optional()
  }).optional()
});

// File operation validation schemas
export const fileOperationSchema = Joi.object({
  type: Joi.string().valid('create', 'update', 'delete', 'move', 'copy').required(),
  path: Joi.string().required(),
  content: Joi.string().when('type', {
    is: Joi.valid('create', 'update'),
    then: Joi.required(),
    otherwise: Joi.optional()
  }),
  newPath: Joi.string().when('type', {
    is: Joi.valid('move', 'copy'),
    then: Joi.required(),
    otherwise: Joi.optional()
  })
});

// Pagination schema
export const paginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  sortBy: Joi.string().optional(),
  sortOrder: Joi.string().valid('asc', 'desc').default('desc')
});

// Common validation utilities
export const validateUUID = Joi.string().uuid();
export const validateEmail = Joi.string().email();
export const validatePassword = Joi.string().min(8).pattern(
  new RegExp('^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@$!%*?&])[A-Za-z\\d@$!%*?&]')
).message('Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character');

// Validation middleware factory
export const validate = (schema: Joi.ObjectSchema) => {
  return (req: any, res: any, next: any) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    
    if (error) {
      const errors = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message
      }));
      
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: errors
      });
    }
    
    req.body = value;
    next();
  };
};

// Query parameter validation
export const validateQuery = (schema: Joi.ObjectSchema) => {
  return (req: any, res: any, next: any) => {
    const { error, value } = schema.validate(req.query, { abortEarly: false });
    
    if (error) {
      const errors = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message
      }));
      
      return res.status(400).json({
        success: false,
        error: 'Query validation failed',
        details: errors
      });
    }
    
    req.query = value;
    next();
  };
};

// Parameter validation
export const validateParams = (schema: Joi.ObjectSchema) => {
  return (req: any, res: any, next: any) => {
    const { error, value } = schema.validate(req.params, { abortEarly: false });
    
    if (error) {
      const errors = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message
      }));
      
      return res.status(400).json({
        success: false,
        error: 'Parameter validation failed',
        details: errors
      });
    }
    
    req.params = value;
    next();
  };
};