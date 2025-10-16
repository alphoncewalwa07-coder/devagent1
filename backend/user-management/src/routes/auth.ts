import { Router } from 'express';
import { AuthController } from '../controllers/AuthController';
import { authenticate } from '../middleware/auth';

export function createAuthRoutes(authController: AuthController): Router {
  const router = Router();

  // Public routes
  router.post('/register', AuthController.registerValidation, authController.register);
  router.post('/login', AuthController.loginValidation, authController.login);
  router.post('/refresh', authController.refreshToken);
  router.get('/verify-email', authController.verifyEmail);
  router.post('/forgot-password', AuthController.passwordResetRequestValidation, authController.requestPasswordReset);
  router.post('/reset-password', AuthController.passwordResetValidation, authController.resetPassword);

  // Protected routes
  router.post('/logout', authenticate, authController.logout);
  router.get('/profile', authenticate, authController.getProfile);
  router.post('/change-password', authenticate, AuthController.changePasswordValidation, authController.changePassword);
  
  // Two-factor authentication routes
  router.post('/2fa/setup', authenticate, authController.setupTwoFactor);
  router.post('/2fa/enable', authenticate, authController.enableTwoFactor);
  router.post('/2fa/disable', authenticate, authController.disableTwoFactor);

  return router;
}