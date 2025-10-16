import { Router } from 'express';
import { AgentController } from '../controllers/AgentController';
import { authenticate } from '../middleware/auth';

export function createAgentRoutes(agentController: AgentController): Router {
  const router = Router();

  // All agent routes require authentication
  router.use(authenticate);

  // Agent CRUD operations
  router.get('/', agentController.getAgents);
  router.post('/', AgentController.createAgentValidation, agentController.createAgent);
  router.get('/stats', agentController.getStats);
  router.get('/available', agentController.findAvailableAgent);
  
  router.get('/:id', agentController.getAgent);
  router.put('/:id', AgentController.updateAgentValidation, agentController.updateAgent);
  router.delete('/:id', agentController.deleteAgent);
  
  // Agent operations
  router.post('/:id/assign', agentController.assignTask);
  router.post('/:id/unassign', agentController.unassignTask);
  router.post('/:id/heartbeat', agentController.heartbeat);
  router.get('/:id/performance', agentController.getPerformance);

  return router;
}