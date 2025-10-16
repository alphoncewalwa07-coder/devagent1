import { Router } from 'express';
import { ExecutionController } from '../controllers/ExecutionController';
import { authenticate } from '../middleware/auth';

export function createExecutionRoutes(executionController: ExecutionController): Router {
  const router = Router();

  // All execution routes require authentication
  router.use(authenticate);

  // Health check (no auth required for this specific endpoint)
  router.get('/health', (req, res, next) => {
    // Skip auth for health check
    req.skipAuth = true;
    next();
  }, executionController.healthCheck);

  // Quick execution endpoint
  router.post('/quick', ExecutionController.executeCodeValidation, executionController.quickExecute);

  // Code analysis endpoint
  router.post('/analyze', [
    ...ExecutionController.executeCodeValidation.slice(0, 2) // Only language and code validation
  ], executionController.analyzeCode);

  // Session management
  router.get('/sessions', executionController.getSessions);
  router.post('/sessions', ExecutionController.createSessionValidation, executionController.createSession);
  
  router.get('/sessions/:sessionId', executionController.getSession);
  router.post('/sessions/:sessionId/initialize', executionController.initializeSession);
  router.post('/sessions/:sessionId/execute', ExecutionController.executeCodeValidation, executionController.executeCode);
  router.delete('/sessions/:sessionId', executionController.terminateSession);
  
  // Session monitoring
  router.get('/sessions/:sessionId/logs', executionController.getSessionLogs);
  router.get('/sessions/:sessionId/stats', executionController.getSessionStats);

  return router;
}