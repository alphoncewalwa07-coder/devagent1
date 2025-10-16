import { Request, Response } from 'express';
import { body, validationResult, query } from 'express-validator';
import { UserRepository, UpdateUserData } from '../models/User';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class UserController {
  private userRepository: UserRepository;

  constructor(userRepository: UserRepository) {
    this.userRepository = userRepository;
  }

  // Validation rules
  static updateProfileValidation = [
    body('username').optional().isLength({ min: 3, max: 30 }).matches(/^[a-zA-Z0-9_-]+$/).withMessage('Username must be 3-30 characters and contain only letters, numbers, underscores, and hyphens'),
    body('email').optional().isEmail().normalizeEmail().withMessage('Valid email is required')
  ];

  static updateUserValidation = [
    body('username').optional().isLength({ min: 3, max: 30 }).matches(/^[a-zA-Z0-9_-]+$/).withMessage('Username must be 3-30 characters and contain only letters, numbers, underscores, and hyphens'),
    body('email').optional().isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('role').optional().isIn(['admin', 'developer', 'user']).withMessage('Invalid role'),
    body('isActive').optional().isBoolean().withMessage('isActive must be a boolean')
  ];

  getProfile = async (req: any, res: Response): Promise<void> => {
    try {
      const userId = req.user.userId;
      const user = await this.userRepository.findById(userId);

      if (!user) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      // Remove sensitive data
      const { password, twoFactorSecret, emailVerificationToken, passwordResetToken, ...profile } = user;

      res.status(200).json(createSuccessResponse(profile));
    } catch (error) {
      logger.error('Get profile error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  updateProfile = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const userId = req.user.userId;
      const { username, email } = req.body;

      // Check if email is already taken by another user
      if (email) {
        const emailTaken = await this.userRepository.isEmailTaken(email, userId);
        if (emailTaken) {
          res.status(400).json(createErrorResponse('Email address is already in use'));
          return;
        }
      }

      // Check if username is already taken by another user
      if (username) {
        const usernameTaken = await this.userRepository.isUsernameTaken(username, userId);
        if (usernameTaken) {
          res.status(400).json(createErrorResponse('Username is already taken'));
          return;
        }
      }

      const updateData: UpdateUserData = {};
      if (username) updateData.username = username;
      if (email) updateData.email = email;

      const updatedUser = await this.userRepository.update(userId, updateData);

      if (!updatedUser) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      // Remove sensitive data
      const { password, twoFactorSecret, emailVerificationToken, passwordResetToken, ...profile } = updatedUser;

      logger.info('User profile updated', {
        userId,
        updatedFields: Object.keys(updateData)
      });

      res.status(200).json(createSuccessResponse(profile, 'Profile updated successfully'));
    } catch (error) {
      logger.error('Update profile error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getUsers = async (req: any, res: Response): Promise<void> => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 100);
      const tenantId = req.user.tenantId;

      const result = await this.userRepository.findByTenant(tenantId, page, limit);

      // Remove sensitive data from all users
      const users = result.users.map(user => {
        const { password, twoFactorSecret, emailVerificationToken, passwordResetToken, ...safeUser } = user;
        return safeUser;
      });

      res.status(200).json(createSuccessResponse({
        users,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error) {
      logger.error('Get users error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getUserById = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const user = await this.userRepository.findById(id);

      if (!user) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      // Check if user belongs to the same tenant (unless admin)
      if (req.user.role !== 'admin' && user.tenantId !== req.user.tenantId) {
        res.status(403).json(createErrorResponse('Access denied'));
        return;
      }

      // Remove sensitive data
      const { password, twoFactorSecret, emailVerificationToken, passwordResetToken, ...safeUser } = user;

      res.status(200).json(createSuccessResponse(safeUser));
    } catch (error) {
      logger.error('Get user by ID error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  updateUser = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { id } = req.params;
      const { username, email, role, isActive } = req.body;

      const user = await this.userRepository.findById(id);
      if (!user) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      // Check if email is already taken by another user
      if (email && email !== user.email) {
        const emailTaken = await this.userRepository.isEmailTaken(email, id);
        if (emailTaken) {
          res.status(400).json(createErrorResponse('Email address is already in use'));
          return;
        }
      }

      // Check if username is already taken by another user
      if (username && username !== user.username) {
        const usernameTaken = await this.userRepository.isUsernameTaken(username, id);
        if (usernameTaken) {
          res.status(400).json(createErrorResponse('Username is already taken'));
          return;
        }
      }

      const updateData: UpdateUserData = {};
      if (username !== undefined) updateData.username = username;
      if (email !== undefined) updateData.email = email;
      if (role !== undefined) updateData.role = role;
      if (isActive !== undefined) updateData.isActive = isActive;

      const updatedUser = await this.userRepository.update(id, updateData);

      if (!updatedUser) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      // Remove sensitive data
      const { password, twoFactorSecret, emailVerificationToken, passwordResetToken, ...safeUser } = updatedUser;

      logger.info('User updated by admin', {
        adminId: req.user.userId,
        userId: id,
        updatedFields: Object.keys(updateData)
      });

      res.status(200).json(createSuccessResponse(safeUser, 'User updated successfully'));
    } catch (error) {
      logger.error('Update user error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  deleteUser = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      // Prevent self-deletion
      if (id === req.user.userId) {
        res.status(400).json(createErrorResponse('Cannot delete your own account'));
        return;
      }

      const user = await this.userRepository.findById(id);
      if (!user) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      const deleted = await this.userRepository.delete(id);

      if (deleted) {
        logger.info('User deleted by admin', {
          adminId: req.user.userId,
          deletedUserId: id,
          deletedUserEmail: user.email
        });

        res.status(200).json(createSuccessResponse(null, 'User deleted successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to delete user'));
      }
    } catch (error) {
      logger.error('Delete user error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  activateUser = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const updatedUser = await this.userRepository.update(id, { isActive: true });

      if (!updatedUser) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      logger.info('User activated by admin', {
        adminId: req.user.userId,
        userId: id
      });

      res.status(200).json(createSuccessResponse(null, 'User activated successfully'));
    } catch (error) {
      logger.error('Activate user error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  deactivateUser = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      // Prevent self-deactivation
      if (id === req.user.userId) {
        res.status(400).json(createErrorResponse('Cannot deactivate your own account'));
        return;
      }

      const updatedUser = await this.userRepository.update(id, { isActive: false });

      if (!updatedUser) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      logger.info('User deactivated by admin', {
        adminId: req.user.userId,
        userId: id
      });

      res.status(200).json(createSuccessResponse(null, 'User deactivated successfully'));
    } catch (error) {
      logger.error('Deactivate user error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };
}