import { Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { AuthService } from '../services/AuthService';
import { TwoFactorService } from '../services/TwoFactorService';
import { UserRepository } from '../models/User';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class AuthController {
  private authService: AuthService;
  private twoFactorService: TwoFactorService;
  private userRepository: UserRepository;

  constructor(authService: AuthService, twoFactorService: TwoFactorService, userRepository: UserRepository) {
    this.authService = authService;
    this.twoFactorService = twoFactorService;
    this.userRepository = userRepository;
  }

  // Validation rules
  static registerValidation = [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('username').isLength({ min: 3, max: 30 }).matches(/^[a-zA-Z0-9_-]+$/).withMessage('Username must be 3-30 characters and contain only letters, numbers, underscores, and hyphens'),
    body('password').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/).withMessage('Password must be at least 8 characters with uppercase, lowercase, number, and special character'),
    body('tenantId').optional().isUUID().withMessage('Invalid tenant ID')
  ];

  static loginValidation = [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
    body('twoFactorCode').optional().isLength({ min: 6, max: 6 }).isNumeric().withMessage('Two-factor code must be 6 digits')
  ];

  static passwordResetRequestValidation = [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required')
  ];

  static passwordResetValidation = [
    body('token').notEmpty().withMessage('Reset token is required'),
    body('newPassword').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/).withMessage('Password must be at least 8 characters with uppercase, lowercase, number, and special character')
  ];

  static changePasswordValidation = [
    body('currentPassword').notEmpty().withMessage('Current password is required'),
    body('newPassword').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/).withMessage('Password must be at least 8 characters with uppercase, lowercase, number, and special character')
  ];

  register = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { email, username, password, tenantId } = req.body;

      const result = await this.authService.register({
        email,
        username,
        password,
        tenantId
      });

      if (result.success) {
        res.status(201).json(createSuccessResponse(result.user, result.message));
      } else {
        res.status(400).json(createErrorResponse(result.message || 'Registration failed'));
      }
    } catch (error) {
      logger.error('Registration error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  login = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { email, password, twoFactorCode } = req.body;

      const result = await this.authService.login({
        email,
        password,
        twoFactorCode
      });

      if (result.success) {
        // Set refresh token as httpOnly cookie
        if (result.refreshToken) {
          res.cookie('refreshToken', result.refreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
          });
        }

        res.status(200).json(createSuccessResponse({
          user: result.user,
          token: result.token
        }, result.message));
      } else {
        const statusCode = result.requiresTwoFactor ? 202 : 401;
        res.status(statusCode).json(createErrorResponse(result.message || 'Login failed', undefined, {
          requiresTwoFactor: result.requiresTwoFactor
        }));
      }
    } catch (error) {
      logger.error('Login error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  refreshToken = async (req: Request, res: Response): Promise<void> => {
    try {
      const refreshToken = req.cookies.refreshToken || req.body.refreshToken;

      if (!refreshToken) {
        res.status(401).json(createErrorResponse('Refresh token is required'));
        return;
      }

      const result = await this.authService.refreshToken(refreshToken);

      if (result.success) {
        // Set new refresh token as httpOnly cookie
        if (result.refreshToken) {
          res.cookie('refreshToken', result.refreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
          });
        }

        res.status(200).json(createSuccessResponse({
          token: result.token
        }));
      } else {
        res.status(401).json(createErrorResponse(result.message || 'Token refresh failed'));
      }
    } catch (error) {
      logger.error('Token refresh error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    try {
      // Clear refresh token cookie
      res.clearCookie('refreshToken');
      res.status(200).json(createSuccessResponse(null, 'Logged out successfully'));
    } catch (error) {
      logger.error('Logout error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  verifyEmail = async (req: Request, res: Response): Promise<void> => {
    try {
      const { token } = req.query;

      if (!token || typeof token !== 'string') {
        res.status(400).json(createErrorResponse('Verification token is required'));
        return;
      }

      const result = await this.authService.verifyEmail(token);

      if (result.success) {
        res.status(200).json(createSuccessResponse(null, result.message));
      } else {
        res.status(400).json(createErrorResponse(result.message));
      }
    } catch (error) {
      logger.error('Email verification error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  requestPasswordReset = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { email } = req.body;

      const result = await this.authService.requestPasswordReset(email);
      
      // Always return success to prevent email enumeration
      res.status(200).json(createSuccessResponse(null, result.message));
    } catch (error) {
      logger.error('Password reset request error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { token, newPassword } = req.body;

      const result = await this.authService.resetPassword(token, newPassword);

      if (result.success) {
        res.status(200).json(createSuccessResponse(null, result.message));
      } else {
        res.status(400).json(createErrorResponse(result.message));
      }
    } catch (error) {
      logger.error('Password reset error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  changePassword = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { currentPassword, newPassword } = req.body;
      const userId = req.user.userId;

      const result = await this.authService.changePassword(userId, currentPassword, newPassword);

      if (result.success) {
        res.status(200).json(createSuccessResponse(null, result.message));
      } else {
        res.status(400).json(createErrorResponse(result.message));
      }
    } catch (error) {
      logger.error('Password change error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  setupTwoFactor = async (req: any, res: Response): Promise<void> => {
    try {
      const userId = req.user.userId;
      const user = await this.userRepository.findById(userId);

      if (!user) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      if (user.twoFactorEnabled) {
        res.status(400).json(createErrorResponse('Two-factor authentication is already enabled'));
        return;
      }

      const setup = this.twoFactorService.generateSecret(user.email);
      const qrCode = await this.twoFactorService.generateQRCode(setup.secret, user.email);

      res.status(200).json(createSuccessResponse({
        secret: setup.secret,
        qrCode,
        backupCodes: this.twoFactorService.formatBackupCodes(setup.backupCodes)
      }));
    } catch (error) {
      logger.error('Two-factor setup error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  enableTwoFactor = async (req: any, res: Response): Promise<void> => {
    try {
      const { secret, token } = req.body;
      const userId = req.user.userId;

      if (!secret || !token) {
        res.status(400).json(createErrorResponse('Secret and token are required'));
        return;
      }

      const isValid = this.twoFactorService.validateSetupToken(secret, token);
      if (!isValid) {
        res.status(400).json(createErrorResponse('Invalid verification code'));
        return;
      }

      const success = await this.userRepository.setupTwoFactor(userId, secret);
      if (success) {
        res.status(200).json(createSuccessResponse(null, 'Two-factor authentication enabled successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to enable two-factor authentication'));
      }
    } catch (error) {
      logger.error('Two-factor enable error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  disableTwoFactor = async (req: any, res: Response): Promise<void> => {
    try {
      const { password, token } = req.body;
      const userId = req.user.userId;

      if (!password || !token) {
        res.status(400).json(createErrorResponse('Password and token are required'));
        return;
      }

      const user = await this.userRepository.findById(userId);
      if (!user) {
        res.status(404).json(createErrorResponse('User not found'));
        return;
      }

      // Verify password
      const passwordService = new (require('@devagent/shared').PasswordService)();
      const isPasswordValid = await passwordService.verifyPassword(password, user.password);
      if (!isPasswordValid) {
        res.status(400).json(createErrorResponse('Invalid password'));
        return;
      }

      // Verify 2FA token
      const isTokenValid = this.twoFactorService.verifyToken(user.twoFactorSecret!, token);
      if (!isTokenValid) {
        res.status(400).json(createErrorResponse('Invalid verification code'));
        return;
      }

      const success = await this.userRepository.disableTwoFactor(userId);
      if (success) {
        res.status(200).json(createSuccessResponse(null, 'Two-factor authentication disabled successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to disable two-factor authentication'));
      }
    } catch (error) {
      logger.error('Two-factor disable error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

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
}