import { Router } from 'express';
import { TaskController } from '../controllers/TaskController';
import { authenticate } from '../middleware/auth';

export function createTaskRoutes(taskController: TaskController): Router {
  const router = Router();

  // All task routes require authentication
  router.use(authenticate);

  // Task CRUD operations
  router.get('/', taskController.getTasks);
  router.post('/', TaskController.createTaskValidation, taskController.createTask);
  router.get('/stats', taskController.getTaskStats);
  router.get('/overdue', taskController.getOverdueTasks);
  router.post('/process-queue', taskController.processQueue);
  
  router.get('/:id', taskController.getTask);
  router.put('/:id', TaskController.updateTaskValidation, taskController.updateTask);
  router.delete('/:id', taskController.deleteTask);
  
  // Task operations
  router.post('/:id/assign', taskController.assignTask);
  router.post('/:id/start', taskController.startTask);
  router.post('/:id/complete', taskController.completeTask);
  router.post('/:id/fail', taskController.failTask);
  router.post('/:id/cancel', taskController.cancelTask);

  return router;
}