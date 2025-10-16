import { Router } from 'express';
import { TenantController } from '../controllers/TenantController';
import { authenticate, authorize } from '../middleware/auth';

export function createTenantRoutes(tenantController: TenantController): Router {
  const router = Router();

  // All tenant routes require authentication
  router.use(authenticate);

  // Admin only routes
  router.get('/', authorize(['admin']), tenantController.getTenants);
  router.post('/', authorize(['admin']), TenantController.createTenantValidation, tenantController.createTenant);
  router.get('/:id', authorize(['admin']), tenantController.getTenantById);
  router.put('/:id', authorize(['admin']), TenantController.updateTenantValidation, tenantController.updateTenant);
  router.delete('/:id', authorize(['admin']), tenantController.deleteTenant);
  router.get('/:id/stats', authorize(['admin']), tenantController.getTenantStats);
  router.get('/:id/users', authorize(['admin']), tenantController.getTenantUsers);

  return router;
}