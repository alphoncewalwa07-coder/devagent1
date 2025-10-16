import { Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { TaskService } from '../services/TaskService';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class TaskController {
  private taskService: TaskService;

  constructor(taskService: TaskService) {
    this.taskService = taskService;
  }

  // Validation rules
  static createTaskValidation = [
    body('title').isLength({ min: 1, max: 200 }).withMessage('Task title must be 1-200 characters'),
    body('description').isLength({ min: 1, max: 2000 }).withMessage('Task description must be 1-2000 characters'),
    body('type').isIn(['code_generation', 'code_review', 'testing', 'debugging', 'refactoring', 'documentation', 'deployment', 'analysis', 'design', 'custom'])
      .withMessage('Invalid task type'),
    body('priority').optional().isIn(['low', 'medium', 'high', 'urgent']).withMessage('Invalid priority'),
    body('projectId').optional().isUUID().withMessage('Invalid project ID'),
    body('input.prompt').isLength({ min: 1, max: 5000 }).withMessage('Task prompt must be 1-5000 characters'),
    body('input.requirements').optional().isArray().withMessage('Requirements must be an array'),
    body('input.constraints').optional().isArray().withMessage('Constraints must be an array'),
    body('dueDate').optional().isISO8601().withMessage('Due date must be a valid ISO 8601 date')
  ];

  static updateTaskValidation = [
    body('title').optional().isLength({ min: 1, max: 200 }).withMessage('Task title must be 1-200 characters'),
    body('description').optional().isLength({ min: 1, max: 2000 }).withMessage('Task description must be 1-2000 characters'),
    body('status').optional().isIn(['pending', 'queued', 'assigned', 'in_progress', 'completed', 'failed', 'cancelled', 'timeout'])
      .withMessage('Invalid task status'),
    body('priority').optional().isIn(['low', 'medium', 'high', 'urgent']).withMessage('Invalid priority')
  ];

  createTask = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { title, description, type, priority, projectId, input, metadata, dueDate } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const taskData = {
        title,
        description,
        type,
        priority: priority || 'medium',
        tenantId,
        projectId,
        createdBy: userId,
        input,
        metadata,
        dueDate: dueDate ? new Date(dueDate) : undefined
      };

      const task = await this.taskService.createTask(taskData);

      logger.info('Task created via API', {
        taskId: task.id,
        title: task.title,
        type: task.type,
        priority: task.priority,
        userId,
        tenantId
      });

      res.status(201).json(createSuccessResponse(task, 'Task created successfully'));
    } catch (error: any) {
      logger.error('Create task error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTasks = async (req: any, res: Response): Promise<void> => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 100);
      const tenantId = req.user.tenantId;

      const filters = {
        status: req.query.status,
        type: req.query.type,
        priority: req.query.priority,
        assignedAgentId: req.query.agentId,
        projectId: req.query.projectId,
        createdBy: req.query.createdBy === 'me' ? req.user.userId : req.query.createdBy,
        search: req.query.search,
        dateFrom: req.query.dateFrom ? new Date(req.query.dateFrom) : undefined,
        dateTo: req.query.dateTo ? new Date(req.query.dateTo) : undefined
      };

      const result = await this.taskService.getTaskRepository().findByTenant(
        tenantId,
        page,
        limit,
        filters
      );

      res.status(200).json(createSuccessResponse({
        tasks: result.tasks,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error) {
      logger.error('Get tasks error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const task = await this.taskService.getTask(id, userId, tenantId);

      if (!task) {
        res.status(404).json(createErrorResponse('Task not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(task));
    } catch (error: any) {
      logger.error('Get task error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  updateTask = async (req: any, res: Response): Promise<void> => {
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

      const updatedTask = await this.taskService.updateTask(id, updateData, userId, tenantId);

      if (!updatedTask) {
        res.status(404).json(createErrorResponse('Task not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(updatedTask, 'Task updated successfully'));
    } catch (error: any) {
      logger.error('Update task error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  deleteTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const deleted = await this.taskService.deleteTask(id, userId, tenantId);

      if (deleted) {
        res.status(200).json(createSuccessResponse(null, 'Task deleted successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to delete task'));
      }
    } catch (error: any) {
      logger.error('Delete task error', error);
      
      if (error.message.includes('Access denied') || error.message.includes('Only task creator')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('in progress')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  assignTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { agentId } = req.body;
      const userId = req.user.userId;

      if (!agentId) {
        res.status(400).json(createErrorResponse('Agent ID is required'));
        return;
      }

      const assigned = await this.taskService.assignTaskToAgent(id, agentId, userId);

      if (assigned) {
        res.status(200).json(createSuccessResponse(null, 'Task assigned successfully'));
      } else {
        res.status(400).json(createErrorResponse('Failed to assign task'));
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

  startTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { agentId } = req.body;

      if (!agentId) {
        res.status(400).json(createErrorResponse('Agent ID is required'));
        return;
      }

      const started = await this.taskService.startTask(id, agentId);

      if (started) {
        res.status(200).json(createSuccessResponse(null, 'Task started successfully'));
      } else {
        res.status(400).json(createErrorResponse('Failed to start task'));
      }
    } catch (error: any) {
      logger.error('Start task error', error);
      
      if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('not assigned') || error.message.includes('not ready')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  completeTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { agentId, output } = req.body;

      if (!agentId) {
        res.status(400).json(createErrorResponse('Agent ID is required'));
        return;
      }

      if (!output) {
        res.status(400).json(createErrorResponse('Task output is required'));
        return;
      }

      const completed = await this.taskService.completeTask(id, agentId, output);

      if (completed) {
        res.status(200).json(createSuccessResponse(null, 'Task completed successfully'));
      } else {
        res.status(400).json(createErrorResponse('Failed to complete task'));
      }
    } catch (error: any) {
      logger.error('Complete task error', error);
      
      if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('not assigned') || error.message.includes('not in progress')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  failTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { agentId, error: taskError } = req.body;

      if (!agentId) {
        res.status(400).json(createErrorResponse('Agent ID is required'));
        return;
      }

      if (!taskError) {
        res.status(400).json(createErrorResponse('Error message is required'));
        return;
      }

      const failed = await this.taskService.failTask(id, agentId, taskError);

      if (failed) {
        res.status(200).json(createSuccessResponse(null, 'Task marked as failed'));
      } else {
        res.status(400).json(createErrorResponse('Failed to mark task as failed'));
      }
    } catch (error: any) {
      logger.error('Fail task error', error);
      
      if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('not assigned')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  cancelTask = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const cancelled = await this.taskService.cancelTask(id, userId, tenantId);

      if (cancelled) {
        res.status(200).json(createSuccessResponse(null, 'Task cancelled successfully'));
      } else {
        res.status(400).json(createErrorResponse('Failed to cancel task'));
      }
    } catch (error: any) {
      logger.error('Cancel task error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('Cannot cancel')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getTaskStats = async (req: any, res: Response): Promise<void> => {
    try {
      const tenantId = req.user.tenantId;
      const stats = await this.taskService.getTaskStats(tenantId);

      res.status(200).json(createSuccessResponse(stats));
    } catch (error) {
      logger.error('Get task stats error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getOverdueTasks = async (req: any, res: Response): Promise<void> => {
    try {
      const tenantId = req.user.tenantId;
      const overdueTasks = await this.taskService.findOverdueTasks();
      
      // Filter by tenant
      const tenantOverdueTasks = overdueTasks.filter(task => task.tenantId === tenantId);

      res.status(200).json(createSuccessResponse({
        tasks: tenantOverdueTasks,
        count: tenantOverdueTasks.length
      }));
    } catch (error) {
      logger.error('Get overdue tasks error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  processQueue = async (req: any, res: Response): Promise<void> => {
    try {
      // This endpoint is typically called by system/admin users
      await this.taskService.processTaskQueue();
      
      res.status(200).json(createSuccessResponse(null, 'Task queue processed'));
    } catch (error) {
      logger.error('Process queue error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTaskRepository() {
    return this.taskService.getTaskRepository();
  }
}