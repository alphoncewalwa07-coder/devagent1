import { Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { TenantRepository, CreateTenantData, UpdateTenantData } from '../models/Tenant';
import { UserRepository } from '../models/User';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class TenantController {
  private tenantRepository: TenantRepository;
  private userRepository: UserRepository;

  constructor(tenantRepository: TenantRepository, userRepository: UserRepository) {
    this.tenantRepository = tenantRepository;
    this.userRepository = userRepository;
  }

  // Validation rules
  static createTenantValidation = [
    body('name').isLength({ min: 2, max: 100 }).withMessage('Tenant name must be 2-100 characters'),
    body('domain').isLength({ min: 2, max: 50 }).matches(/^[a-zA-Z0-9-]+$/).withMessage('Domain must be 2-50 characters and contain only letters, numbers, and hyphens'),
    body('subscriptionPlan').optional().isIn(['basic', 'pro', 'enterprise']).withMessage('Invalid subscription plan'),
    body('settings.maxProjects').optional().isInt({ min: 1, max: 1000 }).withMessage('Max projects must be between 1 and 1000'),
    body('settings.maxUsers').optional().isInt({ min: 1, max: 10000 }).withMessage('Max users must be between 1 and 10000'),
    body('settings.features').optional().isArray().withMessage('Features must be an array')
  ];

  static updateTenantValidation = [
    body('name').optional().isLength({ min: 2, max: 100 }).withMessage('Tenant name must be 2-100 characters'),
    body('domain').optional().isLength({ min: 2, max: 50 }).matches(/^[a-zA-Z0-9-]+$/).withMessage('Domain must be 2-50 characters and contain only letters, numbers, and hyphens'),
    body('subscriptionPlan').optional().isIn(['basic', 'pro', 'enterprise']).withMessage('Invalid subscription plan'),
    body('isActive').optional().isBoolean().withMessage('isActive must be a boolean'),
    body('settings.maxProjects').optional().isInt({ min: 1, max: 1000 }).withMessage('Max projects must be between 1 and 1000'),
    body('settings.maxUsers').optional().isInt({ min: 1, max: 10000 }).withMessage('Max users must be between 1 and 10000'),
    body('settings.features').optional().isArray().withMessage('Features must be an array')
  ];

  getTenants = async (req: Request, res: Response): Promise<void> => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 100);

      const result = await this.tenantRepository.findAll(page, limit);

      res.status(200).json(createSuccessResponse({
        tenants: result.tenants,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error) {
      logger.error('Get tenants error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  createTenant = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { name, domain, settings, subscriptionPlan } = req.body;

      // Check if domain is already taken
      const existingTenant = await this.tenantRepository.findByDomain(domain);
      if (existingTenant) {
        res.status(400).json(createErrorResponse('Domain is already taken'));
        return;
      }

      const tenantData: CreateTenantData = {
        name,
        domain,
        settings,
        subscriptionPlan
      };

      const tenant = await this.tenantRepository.create(tenantData);

      logger.info('Tenant created', {
        tenantId: tenant.id,
        name: tenant.name,
        domain: tenant.domain,
        createdBy: (req as any).user?.userId
      });

      res.status(201).json(createSuccessResponse(tenant, 'Tenant created successfully'));
    } catch (error) {
      logger.error('Create tenant error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTenantById = async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const tenant = await this.tenantRepository.findById(id);

      if (!tenant) {
        res.status(404).json(createErrorResponse('Tenant not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(tenant));
    } catch (error) {
      logger.error('Get tenant by ID error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  updateTenant = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { id } = req.params;
      const { name, domain, settings, isActive, subscriptionPlan, subscriptionExpires } = req.body;

      const tenant = await this.tenantRepository.findById(id);
      if (!tenant) {
        res.status(404).json(createErrorResponse('Tenant not found'));
        return;
      }

      // Check if domain is already taken by another tenant
      if (domain && domain !== tenant.domain) {
        const domainTaken = await this.tenantRepository.isDomainTaken(domain, id);
        if (domainTaken) {
          res.status(400).json(createErrorResponse('Domain is already taken'));
          return;
        }
      }

      const updateData: UpdateTenantData = {};
      if (name !== undefined) updateData.name = name;
      if (domain !== undefined) updateData.domain = domain;
      if (settings !== undefined) updateData.settings = settings;
      if (isActive !== undefined) updateData.isActive = isActive;
      if (subscriptionPlan !== undefined) updateData.subscriptionPlan = subscriptionPlan;
      if (subscriptionExpires !== undefined) updateData.subscriptionExpires = new Date(subscriptionExpires);

      const updatedTenant = await this.tenantRepository.update(id, updateData);

      if (!updatedTenant) {
        res.status(404).json(createErrorResponse('Tenant not found'));
        return;
      }

      logger.info('Tenant updated', {
        tenantId: id,
        updatedFields: Object.keys(updateData),
        updatedBy: (req as any).user?.userId
      });

      res.status(200).json(createSuccessResponse(updatedTenant, 'Tenant updated successfully'));
    } catch (error) {
      logger.error('Update tenant error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  deleteTenant = async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const tenant = await this.tenantRepository.findById(id);
      if (!tenant) {
        res.status(404).json(createErrorResponse('Tenant not found'));
        return;
      }

      try {
        const deleted = await this.tenantRepository.delete(id);

        if (deleted) {
          logger.info('Tenant deleted', {
            tenantId: id,
            tenantName: tenant.name,
            deletedBy: (req as any).user?.userId
          });

          res.status(200).json(createSuccessResponse(null, 'Tenant deleted successfully'));
        } else {
          res.status(500).json(createErrorResponse('Failed to delete tenant'));
        }
      } catch (error: any) {
        if (error.message.includes('existing users')) {
          res.status(400).json(createErrorResponse('Cannot delete tenant with existing users'));
        } else {
          throw error;
        }
      }
    } catch (error) {
      logger.error('Delete tenant error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTenantStats = async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const tenant = await this.tenantRepository.findById(id);
      if (!tenant) {
        res.status(404).json(createErrorResponse('Tenant not found'));
        return;
      }

      const stats = await this.tenantRepository.getTenantStats(id);

      res.status(200).json(createSuccessResponse({
        tenant: {
          id: tenant.id,
          name: tenant.name,
          domain: tenant.domain,
          subscriptionPlan: tenant.subscriptionPlan,
          isActive: tenant.isActive
        },
        stats,
        limits: {
          maxUsers: tenant.settings.maxUsers,
          maxProjects: tenant.settings.maxProjects,
          features: tenant.settings.features
        },
        usage: {
          userUsage: `${stats.userCount}/${tenant.settings.maxUsers}`,
          projectUsage: `${stats.projectCount}/${tenant.settings.maxProjects}`,
          userPercentage: Math.round((stats.userCount / tenant.settings.maxUsers) * 100),
          projectPercentage: Math.round((stats.projectCount / tenant.settings.maxProjects) * 100)
        }
      }));
    } catch (error) {
      logger.error('Get tenant stats error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getTenantUsers = async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 100);

      const tenant = await this.tenantRepository.findById(id);
      if (!tenant) {
        res.status(404).json(createErrorResponse('Tenant not found'));
        return;
      }

      const result = await this.userRepository.findByTenant(id, page, limit);

      // Remove sensitive data from all users
      const users = result.users.map(user => {
        const { password, twoFactorSecret, emailVerificationToken, passwordResetToken, ...safeUser } = user;
        return safeUser;
      });

      res.status(200).json(createSuccessResponse({
        tenant: {
          id: tenant.id,
          name: tenant.name,
          domain: tenant.domain
        },
        users,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error) {
      logger.error('Get tenant users error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };
}