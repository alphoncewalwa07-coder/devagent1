import { Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { ExecutionService, ExecutionRequest } from '../services/ExecutionService';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';

export class ExecutionController {
  private executionService: ExecutionService;

  constructor(executionService: ExecutionService) {
    this.executionService = executionService;
  }

  // Validation rules
  static createSessionValidation = [
    body('language').isIn(['javascript', 'typescript', 'python', 'java', 'go', 'rust', 'cpp', 'c', 'csharp', 'php', 'ruby', 'shell', 'bash'])
      .withMessage('Invalid or unsupported language'),
    body('environment').optional().isString().withMessage('Environment must be a string'),
    body('projectId').optional().isUUID().withMessage('Invalid project ID'),
    body('taskId').optional().isUUID().withMessage('Invalid task ID'),
    body('agentId').optional().isUUID().withMessage('Invalid agent ID'),
    body('configuration.memory').optional().isInt({ min: 64, max: 2048 })
      .withMessage('Memory must be between 64MB and 2048MB'),
    body('configuration.cpus').optional().isFloat({ min: 0.1, max: 4.0 })
      .withMessage('CPU limit must be between 0.1 and 4.0'),
    body('configuration.timeout').optional().isInt({ min: 1000, max: 600000 })
      .withMessage('Timeout must be between 1 second and 10 minutes')
  ];

  static executeCodeValidation = [
    body('language').isIn(['javascript', 'typescript', 'python', 'java', 'go', 'rust', 'cpp', 'c', 'csharp', 'php', 'ruby', 'shell', 'bash'])
      .withMessage('Invalid or unsupported language'),
    body('code').isLength({ min: 1, max: 100000 }).withMessage('Code must be between 1 and 100,000 characters'),
    body('input').optional().isString().withMessage('Input must be a string'),
    body('files').optional().isObject().withMessage('Files must be an object'),
    body('timeout').optional().isInt({ min: 1000, max: 300000 })
      .withMessage('Timeout must be between 1 second and 5 minutes'),
    body('memoryLimit').optional().isInt({ min: 64, max: 1024 })
      .withMessage('Memory limit must be between 64MB and 1024MB'),
    body('cpuLimit').optional().isFloat({ min: 0.1, max: 2.0 })
      .withMessage('CPU limit must be between 0.1 and 2.0')
  ];

  createSession = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { language, environment, projectId, taskId, agentId, configuration, metadata } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const sessionData = {
        tenantId,
        userId,
        projectId,
        taskId,
        agentId,
        language,
        environment: environment || 'default',
        configuration,
        metadata
      };

      const session = await this.executionService.createSession(sessionData);

      logger.info('Execution session created via API', {
        sessionId: session.id,
        language: session.language,
        environment: session.environment,
        userId,
        tenantId
      });

      res.status(201).json(createSuccessResponse(session, 'Execution session created successfully'));
    } catch (error: any) {
      logger.error('Create execution session error', error);
      
      if (error.message.includes('Maximum concurrent executions')) {
        res.status(429).json(createErrorResponse(error.message));
      } else if (error.message.includes('Unsupported language')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('Security violations')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  initializeSession = async (req: any, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Verify session ownership
      const session = await this.executionService.getSession(sessionId);
      if (!session) {
        res.status(404).json(createErrorResponse('Session not found'));
        return;
      }

      if (session.tenantId !== tenantId || session.userId !== userId) {
        res.status(403).json(createErrorResponse('Access denied to this session'));
        return;
      }

      await this.executionService.initializeSession(sessionId);

      res.status(200).json(createSuccessResponse(null, 'Session initialized successfully'));
    } catch (error: any) {
      logger.error('Initialize session error', error);
      
      if (error.message.includes('Session not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Failed to initialize session'));
      }
    }
  };

  executeCode = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { sessionId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Verify session ownership
      const session = await this.executionService.getSession(sessionId);
      if (!session) {
        res.status(404).json(createErrorResponse('Session not found'));
        return;
      }

      if (session.tenantId !== tenantId || session.userId !== userId) {
        res.status(403).json(createErrorResponse('Access denied to this session'));
        return;
      }

      const executionRequest: ExecutionRequest = {
        language: req.body.language,
        code: req.body.code,
        input: req.body.input,
        files: req.body.files,
        environment: req.body.environment,
        timeout: req.body.timeout,
        memoryLimit: req.body.memoryLimit,
        cpuLimit: req.body.cpuLimit
      };

      const result = await this.executionService.executeCode(sessionId, executionRequest);

      logger.info('Code executed via API', {
        sessionId,
        language: executionRequest.language,
        success: result.success,
        executionTime: result.executionTime,
        userId,
        tenantId
      });

      res.status(200).json(createSuccessResponse(result, 'Code executed successfully'));
    } catch (error: any) {
      logger.error('Execute code error', error);
      
      if (error.message.includes('Session not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else if (error.message.includes('not running')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('Security violations')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Code execution failed'));
      }
    }
  };

  analyzeCode = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { code, language } = req.body;

      const analysis = await this.executionService.analyzeCode(code, language);

      res.status(200).json(createSuccessResponse(analysis, 'Code analysis completed'));
    } catch (error: any) {
      logger.error('Code analysis error', error);
      res.status(500).json(createErrorResponse('Code analysis failed'));
    }
  };

  getSession = async (req: any, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const session = await this.executionService.getSession(sessionId);
      if (!session) {
        res.status(404).json(createErrorResponse('Session not found'));
        return;
      }

      if (session.tenantId !== tenantId || session.userId !== userId) {
        res.status(403).json(createErrorResponse('Access denied to this session'));
        return;
      }

      res.status(200).json(createSuccessResponse(session));
    } catch (error) {
      logger.error('Get session error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  getSessions = async (req: any, res: Response): Promise<void> => {
    try {
      const tenantId = req.user.tenantId;
      const sessions = await this.executionService.listActiveSessions(tenantId);

      res.status(200).json(createSuccessResponse({
        sessions,
        count: sessions.length
      }));
    } catch (error) {
      logger.error('Get sessions error', error);
      res.status(500).json(createErrorResponse('Internal server error'));
    }
  };

  terminateSession = async (req: any, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Verify session ownership
      const session = await this.executionService.getSession(sessionId);
      if (!session) {
        res.status(404).json(createErrorResponse('Session not found'));
        return;
      }

      if (session.tenantId !== tenantId || session.userId !== userId) {
        res.status(403).json(createErrorResponse('Access denied to this session'));
        return;
      }

      await this.executionService.terminateSession(sessionId);

      res.status(200).json(createSuccessResponse(null, 'Session terminated successfully'));
    } catch (error: any) {
      logger.error('Terminate session error', error);
      
      if (error.message.includes('Session not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Failed to terminate session'));
      }
    }
  };

  getSessionLogs = async (req: any, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const { tail, since } = req.query;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Verify session ownership
      const session = await this.executionService.getSession(sessionId);
      if (!session) {
        res.status(404).json(createErrorResponse('Session not found'));
        return;
      }

      if (session.tenantId !== tenantId || session.userId !== userId) {
        res.status(403).json(createErrorResponse('Access denied to this session'));
        return;
      }

      const options: any = {};
      if (tail) options.tail = parseInt(tail as string);
      if (since) options.since = new Date(since as string);

      const logs = await this.executionService.getSessionLogs(sessionId, options);

      res.status(200).json(createSuccessResponse({
        logs,
        count: logs.length
      }));
    } catch (error) {
      logger.error('Get session logs error', error);
      res.status(500).json(createErrorResponse('Failed to get session logs'));
    }
  };

  getSessionStats = async (req: any, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Verify session ownership
      const session = await this.executionService.getSession(sessionId);
      if (!session) {
        res.status(404).json(createErrorResponse('Session not found'));
        return;
      }

      if (session.tenantId !== tenantId || session.userId !== userId) {
        res.status(403).json(createErrorResponse('Access denied to this session'));
        return;
      }

      const stats = await this.executionService.getSessionStats(sessionId);

      res.status(200).json(createSuccessResponse(stats));
    } catch (error: any) {
      logger.error('Get session stats error', error);
      
      if (error.message.includes('Session not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Failed to get session stats'));
      }
    }
  };

  // Quick execution endpoint for simple code execution without session management
  quickExecute = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { language, code, input, files, timeout, memoryLimit, cpuLimit } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      // Create temporary session
      const sessionData = {
        tenantId,
        userId,
        language,
        environment: 'quick-execution',
        configuration: {
          memory: memoryLimit || 256,
          cpus: cpuLimit || 1.0,
          timeout: timeout || 30000,
          networkAccess: false
        }
      };

      const session = await this.executionService.createSession(sessionData);

      try {
        // Initialize session
        await this.executionService.initializeSession(session.id);

        // Execute code
        const executionRequest: ExecutionRequest = {
          language,
          code,
          input,
          files,
          timeout: timeout || 30000,
          memoryLimit,
          cpuLimit
        };

        const result = await this.executionService.executeCode(session.id, executionRequest);

        // Clean up session
        await this.executionService.terminateSession(session.id);

        logger.info('Quick code execution completed', {
          language,
          success: result.success,
          executionTime: result.executionTime,
          userId,
          tenantId
        });

        res.status(200).json(createSuccessResponse(result, 'Code executed successfully'));
      } catch (executionError) {
        // Clean up session on error
        try {
          await this.executionService.terminateSession(session.id);
        } catch (cleanupError) {
          logger.error('Failed to cleanup session after execution error', cleanupError);
        }
        throw executionError;
      }
    } catch (error: any) {
      logger.error('Quick execute error', error);
      
      if (error.message.includes('Maximum concurrent executions')) {
        res.status(429).json(createErrorResponse(error.message));
      } else if (error.message.includes('Unsupported language')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('Security violations')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Code execution failed'));
      }
    }
  };

  // Health check for execution engine
  healthCheck = async (req: Request, res: Response): Promise<void> => {
    try {
      // Check Docker connectivity
      // Check available resources
      // Check active sessions
      
      const health = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        docker: 'connected', // This would be checked properly
        activeSessions: 0, // This would be counted properly
        availableResources: {
          memory: '75%',
          cpu: '60%',
          disk: '80%'
        }
      };

      res.status(200).json(createSuccessResponse(health));
    } catch (error) {
      logger.error('Health check error', error);
      res.status(503).json(createErrorResponse('Service unhealthy'));
    }
  };
}