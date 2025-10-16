import { Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { AgentService } from '../services/AgentService';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class AgentController {
  private agentService: AgentService;

  constructor(agentService: AgentService) {
    this.agentService = agentService;
  }

  // Validation rules
  static createAgentValidation = [
    body('name').isLength({ min: 1, max: 100 }).withMessage('Agent name must be 1-100 characters'),
    body('type').isIn(['developer', 'tester', 'reviewer', 'architect', 'devops', 'analyst', 'designer', 'custom'])
      .withMessage('Invalid agent type'),
    body('capabilities').optional().isArray().withMessage('Capabilities must be an array'),
    body('configuration.aiProvider').optional().isIn(['openai', 'anthropic', 'custom'])
      .withMessage('Invalid AI provider'),
    body('configuration.model').optional().isString().withMessage('Model must be a string'),
    body('configuration.maxTokens').optional().isInt({ min: 1, max: 32000 })
      .withMessage('Max tokens must be between 1 and 32000'),
    body('configuration.temperature').optional().isFloat({ min: 0, max: 2 })
      .withMessage('Temperature must be between 0 and 2')
  ];

  static updateAgentValidation = [
    body('name').optional().isLength({ min: 1, max: 100 }).withMessage('Agent name must be 1-100 characters'),
    body('status').optional().isIn(['idle', 'busy', 'offline', 'error', 'maintenance'])
      .withMessage('Invalid agent status'),
    body('capabilities').optional().isArray().withMessage('Capabilities must be an array'),
    body('configuration.model').optional().isString().withMessage('Model must be a string'),
    body('configuration.maxTokens').optional().isInt({ min: 1, max: 32000 })
      .withMessage('Max tokens must be between 1 and 32000'),
    body('configuration.temperature').optional().isFloat({ min: 0, max: 2 })
      .withMessage('Temperature must be between 0 and 2')
  ];

  createAgent = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { name, type, capabilities, configuration, metadata } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const agentData = {
        name,
        type,
        tenantId,
        ownerId: userId,
        capabilities,
        configuration,
        metadata
      };

      const agent = await this.agentService.createAgent(agentData);

      logger.info('Agent created via API', {
        agentId: agent.id,
        name: agent.name,
        type: agent.type,
        userId,
        tenantId
      });

      res.status(201).json(createSuccessResponse(agent, 'Agent created successfully'));
    } catch (error: any) {
      logger.error('Create agent error', error);
      
      if (error.message.includes('already exists')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getAgents = async (req: any, res: Response): Promise<void> => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 100);
      const tenantId = req.user.tenantId;

      const filters = {
        type: req.query.type,
        status: req.query.status,
        ownerId: req.query.owner === 'me' ? req.user.userId : req.query.owner,
        search: req.query.search
      };

      const result = await this.agentService.getAgentRepository().findByTenant(
        tenantId,
        page,
        limit,
        filters
      );

      res.status(200).json(createSuccessResponse({
        agents: result.agents,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error) {
      logger.error('Get agents error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getAgent = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const agent = await this.agentService.getAgent(id, userId, tenantId);

      if (!agent) {
        res.status(404).json(createErrorResponse('Agent not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(agent));
    } catch (error: any) {
      logger.error('Get agent error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  updateAgent = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;
      const updateData = req.body;

      const updatedAgent = await this.agentService.updateAgent(id, updateData, userId, tenantId);

      if (!updatedAgent) {
        res.status(404).json(createErrorResponse('Agent not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(updatedAgent, 'Agent updated successfully'));
    } catch (error: any) {
      logger.error('Update agent error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('already exists')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  deleteAgent = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const deleted = await this.agentService.deleteAgent(id, userId, tenantId);

      if (deleted) {
        res.status(200).json(createSuccessResponse(null, 'Agent deleted successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to delete agent'));
      }
    } catch (error: any) {
      logger.error('Delete agent error', error);
      
      if (error.message.includes('Access denied') || error.message.includes('Only agent owner')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('active tasks')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  assignTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { taskId } = req.body;
      const userId = req.user.userId;

      if (!taskId) {
        res.status(400).json(createErrorResponse('Task ID is required'));
        return;
      }

      const assigned = await this.agentService.assignTask(id, taskId, userId);

      if (assigned) {
        res.status(200).json(createSuccessResponse(null, 'Task assigned to agent successfully'));
      } else {
        res.status(400).json(createErrorResponse('Failed to assign task to agent'));
      }
    } catch (error: any) {
      logger.error('Assign task error', error);
      
      if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('not available') || error.message.includes('capabilities')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  unassignTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { taskId } = req.body;

      if (!taskId) {
        res.status(400).json(createErrorResponse('Task ID is required'));
        return;
      }

      const unassigned = await this.agentService.unassignTask(id, taskId);

      if (unassigned) {
        res.status(200).json(createSuccessResponse(null, 'Task unassigned from agent successfully'));
      } else {
        res.status(400).json(createErrorResponse('Failed to unassign task from agent'));
      }
    } catch (error: any) {
      logger.error('Unassign task error', error);
      
      if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('not assigned')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  heartbeat = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      
      await this.agentService.heartbeat(id);
      
      res.status(200).json(createSuccessResponse(null, 'Heartbeat received'));
    } catch (error) {
      logger.error('Agent heartbeat error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getPerformance = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Check if user has access to this agent
      const agent = await this.agentService.getAgent(id, userId, tenantId);
      if (!agent) {
        res.status(404).json(createErrorResponse('Agent not found'));
        return;
      }

      const performance = await this.agentService.getAgentPerformance(id);
      
      res.status(200).json(createSuccessResponse(performance));
    } catch (error: any) {
      logger.error('Get agent performance error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getStats = async (req: any, res: Response): Promise<void> => {
    try {
      const tenantId = req.user.tenantId;
      const stats = await this.agentService.getAgentStats(tenantId);

      res.status(200).json(createSuccessResponse(stats));
    } catch (error) {
      logger.error('Get agent stats error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  findAvailableAgent = async (req: any, res: Response): Promise<void> => {
    try {
      const { taskType, capabilities } = req.query;
      const tenantId = req.user.tenantId;

      if (!taskType) {
        res.status(400).json(createErrorResponse('Task type is required'));
        return;
      }

      const requiredCapabilities = capabilities 
        ? (capabilities as string).split(',')
        : undefined;

      const agent = await this.agentService.findAvailableAgent(
        tenantId,
        taskType as string,
        requiredCapabilities
      );

      if (agent) {
        res.status(200).json(createSuccessResponse(agent));
      } else {
        res.status(404).json(createErrorResponse('No available agent found'));
      }
    } catch (error) {
      logger.error('Find available agent error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getAgentRepository() {
    return this.agentService.getAgentRepository();
  }
}