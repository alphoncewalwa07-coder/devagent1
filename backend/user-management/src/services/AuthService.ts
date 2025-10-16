import { JwtService, PasswordService, createErrorResponse, logger } from '@devagent/shared';
import { UserRepository, UserModel, LoginData, CreateUserData } from '../models/User';
import { TenantRepository } from '../models/Tenant';
import { EmailService } from './EmailService';
import { TwoFactorService } from './TwoFactorService';
import { config } from '../config';
import crypto from 'crypto';

export interface AuthResult {
  success: boolean;
  user?: Omit<UserModel, 'password'>;
  token?: string;
  refreshToken?: string;
  message?: string;
  requiresTwoFactor?: boolean;
}

export interface RefreshResult {
  success: boolean;
  token?: string;
  refreshToken?: string;
  message?: string;
}

export class AuthService {
  private userRepository: UserRepository;
  private tenantRepository: TenantRepository;
  private jwtService: JwtService;
  private passwordService: PasswordService;
  private emailService: EmailService;
  private twoFactorService: TwoFactorService;

  constructor(
    userRepository: UserRepository,
    tenantRepository: TenantRepository,
    emailService: EmailService,
    twoFactorService: TwoFactorService
  ) {
    this.userRepository = userRepository;
    this.tenantRepository = tenantRepository;
    this.emailService = emailService;
    this.twoFactorService = twoFactorService;
    this.jwtService = new JwtService(config.jwt.secret, config.jwt.expiresIn);
    this.passwordService = new PasswordService(config.security.bcryptRounds);
  }

  async register(userData: CreateUserData): Promise<AuthResult> {
    try {
      // Check if email is already taken
      const existingUser = await this.userRepository.findByEmail(userData.email);
      if (existingUser) {
        return {
          success: false,
          message: 'Email address is already registered'
        };
      }

      // Check if username is already taken
      const existingUsername = await this.userRepository.findByUsername(userData.username);
      if (existingUsername) {
        return {
          success: false,
          message: 'Username is already taken'
        };
      }

      // If tenant is specified, check if it exists and can accept new users
      if (userData.tenantId) {
        const tenant = await this.tenantRepository.findById(userData.tenantId);
        if (!tenant) {
          return {
            success: false,
            message: 'Invalid tenant'
          };
        }

        if (!tenant.isActive) {
          return {
            success: false,
            message: 'Tenant is not active'
          };
        }

        const canCreateUser = await this.tenantRepository.canCreateUser(userData.tenantId);
        if (!canCreateUser) {
          return {
            success: false,
            message: 'Tenant has reached maximum user limit'
          };
        }
      }

      // Hash password
      const hashedPassword = await this.passwordService.hashPassword(userData.password);

      // Create user
      const user = await this.userRepository.create({
        ...userData,
        password: hashedPassword
      });

      // Generate email verification token
      const verificationToken = crypto.randomBytes(32).toString('hex');
      await this.userRepository.setEmailVerificationToken(user.id, verificationToken);

      // Send verification email
      await this.emailService.sendVerificationEmail(user.email, user.username, verificationToken);

      logger.info('User registered successfully', {
        userId: user.id,
        email: user.email,
        tenantId: user.tenantId
      });

      // Return user without password
      const { password, ...userWithoutPassword } = user;

      return {
        success: true,
        user: userWithoutPassword,
        message: 'Registration successful. Please check your email to verify your account.'
      };

    } catch (error) {
      logger.error('Registration failed', error);
      return {
        success: false,
        message: 'Registration failed. Please try again.'
      };
    }
  }

  async login(loginData: LoginData): Promise<AuthResult> {
    try {
      // Find user by email
      const user = await this.userRepository.findByEmail(loginData.email);
      if (!user) {
        return {
          success: false,
          message: 'Invalid email or password'
        };
      }

      // Check if account is locked
      if (user.lockUntil && user.lockUntil > new Date()) {
        const lockTimeRemaining = Math.ceil((user.lockUntil.getTime() - Date.now()) / 1000 / 60);
        return {
          success: false,
          message: `Account is locked. Try again in ${lockTimeRemaining} minutes.`
        };
      }

      // Check if account is active
      if (!user.isActive) {
        return {
          success: false,
          message: 'Account is deactivated. Please contact support.'
        };
      }

      // Verify password
      const isPasswordValid = await this.passwordService.verifyPassword(loginData.password, user.password);
      if (!isPasswordValid) {
        await this.handleFailedLogin(user);
        return {
          success: false,
          message: 'Invalid email or password'
        };
      }

      // Check if email is verified
      if (!user.emailVerified) {
        return {
          success: false,
          message: 'Please verify your email address before logging in.'
        };
      }

      // Check tenant status
      if (user.tenantId) {
        const tenant = await this.tenantRepository.findById(user.tenantId);
        if (!tenant || !tenant.isActive) {
          return {
            success: false,
            message: 'Your organization account is not active. Please contact support.'
          };
        }
      }

      // Check two-factor authentication
      if (user.twoFactorEnabled) {
        if (!loginData.twoFactorCode) {
          return {
            success: false,
            requiresTwoFactor: true,
            message: 'Two-factor authentication code required'
          };
        }

        const isTwoFactorValid = this.twoFactorService.verifyToken(user.twoFactorSecret!, loginData.twoFactorCode);
        if (!isTwoFactorValid) {
          await this.handleFailedLogin(user);
          return {
            success: false,
            message: 'Invalid two-factor authentication code'
          };
        }
      }

      // Reset login attempts on successful login
      await this.userRepository.resetLoginAttempts(user.id);

      // Generate tokens
      const token = this.jwtService.generateToken({
        userId: user.id,
        email: user.email,
        tenantId: user.tenantId,
        role: user.role
      });

      const refreshToken = this.jwtService.generateRefreshToken({
        userId: user.id,
        email: user.email
      });

      logger.info('User logged in successfully', {
        userId: user.id,
        email: user.email,
        tenantId: user.tenantId
      });

      // Return user without password
      const { password, ...userWithoutPassword } = user;

      return {
        success: true,
        user: userWithoutPassword,
        token,
        refreshToken,
        message: 'Login successful'
      };

    } catch (error) {
      logger.error('Login failed', error);
      return {
        success: false,
        message: 'Login failed. Please try again.'
      };
    }
  }

  async refreshToken(refreshToken: string): Promise<RefreshResult> {
    try {
      // Verify refresh token
      const payload = this.jwtService.verifyRefreshToken(refreshToken);
      
      // Find user
      const user = await this.userRepository.findById(payload.userId);
      if (!user || !user.isActive) {
        return {
          success: false,
          message: 'Invalid refresh token'
        };
      }

      // Check tenant status
      if (user.tenantId) {
        const tenant = await this.tenantRepository.findById(user.tenantId);
        if (!tenant || !tenant.isActive) {
          return {
            success: false,
            message: 'Organization account is not active'
          };
        }
      }

      // Generate new tokens
      const newToken = this.jwtService.generateToken({
        userId: user.id,
        email: user.email,
        tenantId: user.tenantId,
        role: user.role
      });

      const newRefreshToken = this.jwtService.generateRefreshToken({
        userId: user.id,
        email: user.email
      });

      return {
        success: true,
        token: newToken,
        refreshToken: newRefreshToken
      };

    } catch (error) {
      logger.error('Token refresh failed', error);
      return {
        success: false,
        message: 'Invalid refresh token'
      };
    }
  }

  async verifyEmail(token: string): Promise<{ success: boolean; message: string }> {
    try {
      const success = await this.userRepository.verifyEmail(token);
      
      if (success) {
        logger.info('Email verified successfully', { token });
        return {
          success: true,
          message: 'Email verified successfully'
        };
      } else {
        return {
          success: false,
          message: 'Invalid or expired verification token'
        };
      }

    } catch (error) {
      logger.error('Email verification failed', error);
      return {
        success: false,
        message: 'Email verification failed'
      };
    }
  }

  async requestPasswordReset(email: string): Promise<{ success: boolean; message: string }> {
    try {
      const user = await this.userRepository.findByEmail(email);
      if (!user) {
        // Don't reveal if email exists or not
        return {
          success: true,
          message: 'If the email address exists, a password reset link has been sent.'
        };
      }

      // Generate reset token
      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetExpires = new Date(Date.now() + config.security.passwordResetExpiry * 1000);

      await this.userRepository.setPasswordResetToken(user.id, resetToken, resetExpires);

      // Send reset email
      await this.emailService.sendPasswordResetEmail(user.email, user.username, resetToken);

      logger.info('Password reset requested', {
        userId: user.id,
        email: user.email
      });

      return {
        success: true,
        message: 'If the email address exists, a password reset link has been sent.'
      };

    } catch (error) {
      logger.error('Password reset request failed', error);
      return {
        success: false,
        message: 'Password reset request failed. Please try again.'
      };
    }
  }

  async resetPassword(token: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    try {
      const user = await this.userRepository.findByPasswordResetToken(token);
      if (!user) {
        return {
          success: false,
          message: 'Invalid or expired reset token'
        };
      }

      // Hash new password
      const hashedPassword = await this.passwordService.hashPassword(newPassword);

      // Update password
      await this.userRepository.updatePassword(user.id, hashedPassword);

      logger.info('Password reset successfully', {
        userId: user.id,
        email: user.email
      });

      return {
        success: true,
        message: 'Password reset successfully'
      };

    } catch (error) {
      logger.error('Password reset failed', error);
      return {
        success: false,
        message: 'Password reset failed. Please try again.'
      };
    }
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    try {
      const user = await this.userRepository.findById(userId);
      if (!user) {
        return {
          success: false,
          message: 'User not found'
        };
      }

      // Verify current password
      const isCurrentPasswordValid = await this.passwordService.verifyPassword(currentPassword, user.password);
      if (!isCurrentPasswordValid) {
        return {
          success: false,
          message: 'Current password is incorrect'
        };
      }

      // Hash new password
      const hashedPassword = await this.passwordService.hashPassword(newPassword);

      // Update password
      await this.userRepository.updatePassword(user.id, hashedPassword);

      logger.info('Password changed successfully', {
        userId: user.id,
        email: user.email
      });

      return {
        success: true,
        message: 'Password changed successfully'
      };

    } catch (error) {
      logger.error('Password change failed', error);
      return {
        success: false,
        message: 'Password change failed. Please try again.'
      };
    }
  }

  private async handleFailedLogin(user: UserModel): Promise<void> {
    await this.userRepository.incrementLoginAttempts(user.id);

    const updatedUser = await this.userRepository.findById(user.id);
    if (updatedUser && updatedUser.loginAttempts >= config.security.maxLoginAttempts) {
      const lockUntil = new Date(Date.now() + config.security.lockoutDuration * 1000);
      await this.userRepository.lockAccount(user.id, lockUntil);

      logger.warn('Account locked due to too many failed login attempts', {
        userId: user.id,
        email: user.email,
        attempts: updatedUser.loginAttempts
      });
    }
  }
}