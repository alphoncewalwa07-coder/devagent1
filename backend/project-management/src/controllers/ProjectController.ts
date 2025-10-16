import { Request, Response } from 'express';
import { body, validationResult, query } from 'express-validator';
import { ProjectService } from '../services/ProjectService';
import { TemplateService } from '../services/TemplateService';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class ProjectController {
  private projectService: ProjectService;
  private templateService: TemplateService;

  constructor(projectService: ProjectService, templateService: TemplateService) {
    this.projectService = projectService;
    this.templateService = templateService;
  }

  // Validation rules
  static createProjectValidation = [
    body('name').isLength({ min: 1, max: 100 }).withMessage('Project name must be 1-100 characters'),
    body('description').optional().isLength({ max: 500 }).withMessage('Description must be less than 500 characters'),
    body('template').optional().isString().withMessage('Template must be a string'),
    body('visibility').optional().isIn(['private', 'team', 'public']).withMessage('Invalid visibility option'),
    body('settings.language').optional().isString().withMessage('Language must be a string'),
    body('settings.framework').optional().isString().withMessage('Framework must be a string')
  ];

  static updateProjectValidation = [
    body('name').optional().isLength({ min: 1, max: 100 }).withMessage('Project name must be 1-100 characters'),
    body('description').optional().isLength({ max: 500 }).withMessage('Description must be less than 500 characters'),
    body('status').optional().isIn(['active', 'archived']).withMessage('Invalid status'),
    body('visibility').optional().isIn(['private', 'team', 'public']).withMessage('Invalid visibility option')
  ];

  createProject = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { name, description, template, visibility, settings, metadata } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const projectData = {
        name,
        description,
        tenantId,
        ownerId: userId,
        template: template || 'blank',
        visibility: visibility || 'private',
        settings,
        metadata
      };

      const project = await this.projectService.createProject(projectData);

      logger.info('Project created via API', {
        projectId: project.id,
        name: project.name,
        userId,
        tenantId
      });

      res.status(201).json(createSuccessResponse(project, 'Project created successfully'));
    } catch (error: any) {
      logger.error('Create project error', error);
      
      if (error.message.includes('already taken')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('Maximum number')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getProjects = async (req: any, res: Response): Promise<void> => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 100);
      const tenantId = req.user.tenantId;
      const userId = req.user.userId;

      const filters = {
        status: req.query.status,
        visibility: req.query.visibility,
        ownerId: req.query.owner === 'me' ? userId : req.query.owner,
        search: req.query.search,
        tags: req.query.tags ? req.query.tags.split(',') : undefined
      };

      const result = await this.projectService.getProjectRepository().findByTenant(
        tenantId,
        page,
        limit,
        filters
      );

      res.status(200).json(createSuccessResponse({
        projects: result.projects,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error) {
      logger.error('Get projects error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getProject = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const project = await this.projectService.getProject(id, userId, tenantId);

      if (!project) {
        res.status(404).json(createErrorResponse('Project not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(project));
    } catch (error: any) {
      logger.error('Get project error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  updateProject = async (req: any, res: Response): Promise<void> => {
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

      const updatedProject = await this.projectService.updateProject(id, updateData, userId, tenantId);

      if (!updatedProject) {
        res.status(404).json(createErrorResponse('Project not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(updatedProject, 'Project updated successfully'));
    } catch (error: any) {
      logger.error('Update project error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('already taken')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  deleteProject = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const deleted = await this.projectService.deleteProject(id, userId, tenantId);

      if (deleted) {
        res.status(200).json(createSuccessResponse(null, 'Project deleted successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to delete project'));
      }
    } catch (error: any) {
      logger.error('Delete project error', error);
      
      if (error.message.includes('Access denied') || error.message.includes('Only project owner')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  duplicateProject = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { name } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      if (!name || name.trim() === '') {
        res.status(400).json(createErrorResponse('New project name is required'));
        return;
      }

      const duplicatedProject = await this.projectService.duplicateProject(id, name, userId, tenantId);

      res.status(201).json(createSuccessResponse(duplicatedProject, 'Project duplicated successfully'));
    } catch (error: any) {
      logger.error('Duplicate project error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('already taken')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  archiveProject = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const archived = await this.projectService.archiveProject(id, userId, tenantId);

      if (archived) {
        res.status(200).json(createSuccessResponse(null, 'Project archived successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to archive project'));
      }
    } catch (error: any) {
      logger.error('Archive project error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  restoreProject = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const restored = await this.projectService.restoreProject(id, userId, tenantId);

      if (restored) {
        res.status(200).json(createSuccessResponse(null, 'Project restored successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to restore project'));
      }
    } catch (error: any) {
      logger.error('Restore project error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  addCollaborator = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { collaboratorId } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      if (!collaboratorId) {
        res.status(400).json(createErrorResponse('Collaborator ID is required'));
        return;
      }

      const added = await this.projectService.addCollaborator(id, collaboratorId, userId, tenantId);

      if (added) {
        res.status(200).json(createSuccessResponse(null, 'Collaborator added successfully'));
      } else {
        res.status(400).json(createErrorResponse('Collaborator is already added or does not exist'));
      }
    } catch (error: any) {
      logger.error('Add collaborator error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  removeCollaborator = async (req: any, res: Response): Promise<void> => {
    try {
      const { id, collaboratorId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const removed = await this.projectService.removeCollaborator(id, collaboratorId, userId, tenantId);

      if (removed) {
        res.status(200).json(createSuccessResponse(null, 'Collaborator removed successfully'));
      } else {
        res.status(400).json(createErrorResponse('Collaborator not found or already removed'));
      }
    } catch (error: any) {
      logger.error('Remove collaborator error', error);
      
      if (error.message.includes('Access denied') || error.message.includes('Only project owner')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('Cannot remove')) {
        res.status(400).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getProjectStats = async (req: any, res: Response): Promise<void> => {
    try {
      const tenantId = req.user.tenantId;
      const stats = await this.projectService.getProjectStats(tenantId);

      res.status(200).json(createSuccessResponse(stats));
    } catch (error) {
      logger.error('Get project stats error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTemplates = async (req: Request, res: Response): Promise<void> => {
    try {
      const category = req.query.category as string;
      const language = req.query.language as string;
      const search = req.query.search as string;

      let templates;

      if (search) {
        templates = this.templateService.searchTemplates(search);
      } else if (category) {
        templates = this.templateService.getTemplatesByCategory(category);
      } else if (language) {
        templates = this.templateService.getTemplatesByLanguage(language);
      } else {
        templates = this.templateService.getAvailableTemplates();
      }

      res.status(200).json(createSuccessResponse(templates));
    } catch (error) {
      logger.error('Get templates error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTemplate = async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const template = this.templateService.getTemplate(id);

      if (!template) {
        res.status(404).json(createErrorResponse('Template not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(template));
    } catch (error) {
      logger.error('Get template error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };
}