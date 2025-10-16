import { Router } from 'express';
import { ProjectController } from '../controllers/ProjectController';
import { authenticate } from '../middleware/auth';

export function createProjectRoutes(projectController: ProjectController): Router {
  const router = Router();

  // All project routes require authentication
  router.use(authenticate);

  // Project CRUD operations
  router.get('/', projectController.getProjects);
  router.post('/', ProjectController.createProjectValidation, projectController.createProject);
  router.get('/stats', projectController.getProjectStats);
  router.get('/templates', projectController.getTemplates);
  router.get('/templates/:id', projectController.getTemplate);
  
  router.get('/:id', projectController.getProject);
  router.put('/:id', ProjectController.updateProjectValidation, projectController.updateProject);
  router.delete('/:id', projectController.deleteProject);
  
  // Project actions
  router.post('/:id/duplicate', projectController.duplicateProject);
  router.post('/:id/archive', projectController.archiveProject);
  router.post('/:id/restore', projectController.restoreProject);
  
  // Collaborator management
  router.post('/:id/collaborators', projectController.addCollaborator);
  router.delete('/:id/collaborators/:collaboratorId', projectController.removeCollaborator);

  return router;
}