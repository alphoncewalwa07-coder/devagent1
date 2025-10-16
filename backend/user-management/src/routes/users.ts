import { Router } from 'express';
import { UserController } from '../controllers/UserController';
import { authenticate, authorize } from '../middleware/auth';

export function createUserRoutes(userController: UserController): Router {
  const router = Router();

  // All user routes require authentication
  router.use(authenticate);

  // User profile routes
  router.get('/profile', userController.getProfile);
  router.put('/profile', UserController.updateProfileValidation, userController.updateProfile);

  // Admin only routes
  router.get('/', authorize(['admin']), userController.getUsers);
  router.get('/:id', authorize(['admin']), userController.getUserById);
  router.put('/:id', authorize(['admin']), UserController.updateUserValidation, userController.updateUser);
  router.delete('/:id', authorize(['admin']), userController.deleteUser);
  router.post('/:id/activate', authorize(['admin']), userController.activateUser);
  router.post('/:id/deactivate', authorize(['admin']), userController.deactivateUser);

  return router;
}