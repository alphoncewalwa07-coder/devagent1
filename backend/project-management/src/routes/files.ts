import { Router } from 'express';
import { FileController } from '../controllers/FileController';
import { authenticate } from '../middleware/auth';

export function createFileRoutes(fileController: FileController): Router {
  const router = Router();

  // All file routes require authentication
  router.use(authenticate);

  // File CRUD operations
  router.post('/', FileController.createFileValidation, fileController.createFile);
  router.post('/upload', fileController.uploadFiles);
  router.get('/:id', fileController.getFile);
  router.put('/:id', FileController.updateFileValidation, fileController.updateFile);
  router.delete('/:id', fileController.deleteFile);
  router.get('/:id/download', fileController.downloadFile);

  // File operations
  router.post('/:id/move', fileController.moveFile);
  router.post('/:id/copy', fileController.copyFile);

  // Project file operations
  router.get('/project/:projectId', fileController.getProjectFiles);
  router.get('/project/:projectId/tree', fileController.getFileTree);
  router.get('/project/:projectId/file', fileController.getFileByPath);
  router.get('/project/:projectId/search', fileController.searchFiles);

  return router;
}