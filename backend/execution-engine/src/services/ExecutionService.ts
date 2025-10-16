import { ExecutionSessionRepository, ExecutionSession, CreateExecutionSessionData, UpdateExecutionSessionData } from '../models/ExecutionSession';
import { ContainerService, ExecResult } from './ContainerService';
import { WorkspaceService } from './WorkspaceService';
import { SecurityService } from './SecurityService';
import { logger } from '@devagent/shared';
import { config } from '../config';
import { EventEmitter } from 'events';

export interface ExecutionRequest {
  language: string;
  code: string;
  input?: string;
  files?: { [filename: string]: string };
  environment?: string;
  timeout?: number;
  memoryLimit?: number;
  cpuLimit?: number;
}

export interface ExecutionResult {
  success: boolean;
  output: string;
  error?: string;
  exitCode: number;
  executionTime: number;
  memoryUsed: number;
  cpuUsed: number;
  files?: { [filename: string]: string };
  logs: string[];
}

export interface CodeAnalysisResult {
  language: string;
  complexity: number;
  linesOfCode: number;
  dependencies: string[];
  securityIssues: string[];
  suggestions: string[];
}

export class ExecutionService extends EventEmitter {
  private sessionRepository: ExecutionSessionRepository;
  private containerService: ContainerService;
  private workspaceService: WorkspaceService;
  private securityService: SecurityService;
  private activeSessions: Map<string, ExecutionSession> = new Map();

  constructor(
    sessionRepository: ExecutionSessionRepository,
    containerService: ContainerService,
    workspaceService: WorkspaceService,
    securityService: SecurityService
  ) {
    super();
    this.sessionRepository = sessionRepository;
    this.containerService = containerService;
    this.workspaceService = workspaceService;
    this.securityService = securityService;

    this.startSessionMonitoring();
  }

  async createSession(data: CreateExecutionSessionData): Promise<ExecutionSession> {
    try {
      // Validate request
      await this.validateSessionRequest(data);

      // Create session in database
      const session = await this.sessionRepository.create(data);

      // Create workspace
      await this.workspaceService.createWorkspace(session.workspaceId, session.tenantId);

      // Store in active sessions
      this.activeSessions.set(session.id, session);

      logger.info('Execution session created', {
        sessionId: session.id,
        language: session.language,
        environment: session.environment,
        userId: session.userId,
        tenantId: session.tenantId
      });

      this.emit('sessionCreated', session);
      return session;
    } catch (error) {
      logger.error('Failed to create execution session', {
        error: (error as Error).message,
        data
      });
      throw error;
    }
  }

  async initializeSession(sessionId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) {
      throw new Error('Session not found');
    }

    try {
      // Update status to initializing
      await this.updateSessionStatus(sessionId, 'initializing');

      // Create and start container
      const containerId = await this.containerService.createContainer(session);
      await this.containerService.startContainer(sessionId);

      // Update session with container ID
      await this.sessionRepository.update(sessionId, {
        containerId,
        startedAt: new Date()
      });

      // Setup workspace in container
      await this.setupContainerWorkspace(session);

      // Update status to running
      await this.updateSessionStatus(sessionId, 'running');

      logger.info('Execution session initialized', {
        sessionId,
        containerId
      });

      this.emit('sessionInitialized', session);
    } catch (error) {
      await this.updateSessionStatus(sessionId, 'failed');
      logger.error('Failed to initialize execution session', {
        sessionId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async executeCode(sessionId: string, request: ExecutionRequest): Promise<ExecutionResult> {
    const session = await this.getSession(sessionId);
    if (!session) {
      throw new Error('Session not found');
    }

    if (session.status !== 'running') {
      throw new Error(`Session is not running. Current status: ${session.status}`);
    }

    const startTime = Date.now();

    try {
      // Security validation
      await this.securityService.validateCode(request.code, request.language);

      // Prepare execution environment
      await this.prepareExecution(session, request);

      // Execute code
      const result = await this.performExecution(session, request);

      // Collect results
      const executionResult = await this.collectExecutionResults(session, result, startTime);

      // Update session activity
      await this.sessionRepository.update(sessionId, {
        lastActivityAt: new Date()
      });

      logger.info('Code execution completed', {
        sessionId,
        language: request.language,
        success: executionResult.success,
        executionTime: executionResult.executionTime
      });

      this.emit('codeExecuted', { session, request, result: executionResult });
      return executionResult;
    } catch (error) {
      const executionTime = Date.now() - startTime;
      const errorResult: ExecutionResult = {
        success: false,
        output: '',
        error: (error as Error).message,
        exitCode: 1,
        executionTime,
        memoryUsed: 0,
        cpuUsed: 0,
        logs: [`Error: ${(error as Error).message}`]
      };

      logger.error('Code execution failed', {
        sessionId,
        language: request.language,
        error: (error as Error).message,
        executionTime
      });

      this.emit('executionFailed', { session, request, error });
      return errorResult;
    }
  }

  async analyzeCode(code: string, language: string): Promise<CodeAnalysisResult> {
    try {
      // Basic code analysis
      const linesOfCode = code.split('\n').filter(line => line.trim().length > 0).length;
      const complexity = this.calculateComplexity(code, language);
      const dependencies = this.extractDependencies(code, language);
      const securityIssues = await this.securityService.analyzeCode(code, language);

      const result: CodeAnalysisResult = {
        language,
        complexity,
        linesOfCode,
        dependencies,
        securityIssues,
        suggestions: this.generateSuggestions(code, language, complexity)
      };

      logger.info('Code analysis completed', {
        language,
        linesOfCode,
        complexity,
        dependenciesCount: dependencies.length,
        securityIssuesCount: securityIssues.length
      });

      return result;
    } catch (error) {
      logger.error('Code analysis failed', {
        language,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async getSession(sessionId: string): Promise<ExecutionSession | null> {
    // Try to get from active sessions first
    const activeSession = this.activeSessions.get(sessionId);
    if (activeSession) {
      return activeSession;
    }

    // Get from database
    const session = await this.sessionRepository.findById(sessionId);
    if (session) {
      this.activeSessions.set(sessionId, session);
    }

    return session;
  }

  async updateSession(sessionId: string, data: UpdateExecutionSessionData): Promise<ExecutionSession | null> {
    const updatedSession = await this.sessionRepository.update(sessionId, data);
    
    if (updatedSession) {
      this.activeSessions.set(sessionId, updatedSession);
      this.emit('sessionUpdated', updatedSession);
    }

    return updatedSession;
  }

  async terminateSession(sessionId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) {
      return;
    }

    try {
      // Stop and remove container
      await this.containerService.removeContainer(sessionId);

      // Clean up workspace
      await this.workspaceService.cleanupWorkspace(session.workspaceId);

      // Update session status
      await this.updateSessionStatus(sessionId, 'completed');

      // Remove from active sessions
      this.activeSessions.delete(sessionId);

      logger.info('Execution session terminated', { sessionId });
      this.emit('sessionTerminated', session);
    } catch (error) {
      logger.error('Failed to terminate execution session', {
        sessionId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async getSessionLogs(sessionId: string, options: { tail?: number; since?: Date } = {}): Promise<string[]> {
    try {
      const containerLogs = await this.containerService.getContainerLogs(sessionId, {
        stdout: true,
        stderr: true,
        tail: options.tail,
        since: options.since
      });

      return containerLogs.split('\n').filter(line => line.trim().length > 0);
    } catch (error) {
      logger.error('Failed to get session logs', {
        sessionId,
        error: (error as Error).message
      });
      return [];
    }
  }

  async getSessionStats(sessionId: string): Promise<any> {
    const session = await this.getSession(sessionId);
    if (!session) {
      throw new Error('Session not found');
    }

    const containerInfo = await this.containerService.getContainerInfo(sessionId);
    const workspaceInfo = await this.workspaceService.getWorkspaceInfo(session.workspaceId);

    return {
      session: {
        id: session.id,
        status: session.status,
        language: session.language,
        environment: session.environment,
        createdAt: session.createdAt,
        startedAt: session.startedAt,
        lastActivityAt: session.lastActivityAt
      },
      container: containerInfo,
      workspace: workspaceInfo,
      resources: session.metadata.resources,
      performance: session.metadata.performance
    };
  }

  async listActiveSessions(tenantId: string): Promise<ExecutionSession[]> {
    return this.sessionRepository.findActiveSessions(tenantId);
  }

  private async validateSessionRequest(data: CreateExecutionSessionData): Promise<void> {
    // Check concurrent session limits
    const activeSessions = await this.sessionRepository.findActiveSessions(data.tenantId);
    if (activeSessions.length >= config.execution.maxConcurrentExecutions) {
      throw new Error('Maximum concurrent executions reached');
    }

    // Validate language support
    const supportedLanguages = Object.keys(config.execution.images);
    if (!supportedLanguages.includes(data.language.toLowerCase())) {
      throw new Error(`Unsupported language: ${data.language}`);
    }

    // Additional security validations
    await this.securityService.validateSessionRequest(data);
  }

  private async updateSessionStatus(sessionId: string, status: any): Promise<void> {
    await this.sessionRepository.update(sessionId, { status });
    
    const session = this.activeSessions.get(sessionId);
    if (session) {
      session.status = status;
      this.activeSessions.set(sessionId, session);
    }
  }

  private async setupContainerWorkspace(session: ExecutionSession): Promise<void> {
    const commands = this.getSetupCommands(session.language, session.environment);
    
    for (const command of commands) {
      try {
        await this.containerService.executeCommand(session.id, command, {
          workingDir: session.configuration.workingDirectory,
          timeout: 30000 // 30 seconds for setup commands
        });
      } catch (error) {
        logger.warn('Setup command failed', {
          sessionId: session.id,
          command: command.join(' '),
          error: (error as Error).message
        });
      }
    }
  }

  private async prepareExecution(session: ExecutionSession, request: ExecutionRequest): Promise<void> {
    // Write code to file
    const filename = this.getExecutionFilename(request.language);
    await this.workspaceService.writeFile(
      session.workspaceId,
      filename,
      request.code
    );

    // Write additional files if provided
    if (request.files) {
      for (const [filename, content] of Object.entries(request.files)) {
        await this.workspaceService.writeFile(session.workspaceId, filename, content);
      }
    }

    // Write input file if provided
    if (request.input) {
      await this.workspaceService.writeFile(session.workspaceId, 'input.txt', request.input);
    }
  }

  private async performExecution(session: ExecutionSession, request: ExecutionRequest): Promise<ExecResult> {
    const command = this.getExecutionCommand(request.language, request);
    const timeout = request.timeout || session.configuration.timeout;

    return this.containerService.executeCommand(session.id, command, {
      workingDir: session.configuration.workingDirectory,
      timeout
    });
  }

  private async collectExecutionResults(
    session: ExecutionSession,
    execResult: ExecResult,
    startTime: number
  ): Promise<ExecutionResult> {
    const executionTime = Date.now() - startTime;
    
    // Get container stats
    const containerInfo = await this.containerService.getContainerInfo(session.id);
    const stats = containerInfo?.stats;

    // Collect output files
    const outputFiles = await this.workspaceService.listFiles(session.workspaceId);
    const files: { [filename: string]: string } = {};
    
    for (const file of outputFiles) {
      if (file.type === 'file' && file.size < config.storage.maxFileSize) {
        try {
          const content = await this.workspaceService.readFile(session.workspaceId, file.path);
          files[file.name] = content;
        } catch (error) {
          // Skip files that can't be read
        }
      }
    }

    return {
      success: execResult.exitCode === 0,
      output: execResult.stdout,
      error: execResult.stderr || undefined,
      exitCode: execResult.exitCode,
      executionTime,
      memoryUsed: stats?.memoryUsage || 0,
      cpuUsed: stats?.cpuUsage || 0,
      files,
      logs: [execResult.stdout, execResult.stderr].filter(Boolean)
    };
  }

  private getSetupCommands(language: string, environment: string): string[][] {
    const commands: { [key: string]: string[][] } = {
      node: [
        ['npm', 'init', '-y'],
        ['npm', 'install', '--save-dev', '@types/node']
      ],
      python: [
        ['pip', 'install', '--upgrade', 'pip'],
        ['pip', 'install', 'requests', 'numpy', 'pandas']
      ],
      java: [
        ['mkdir', '-p', 'src'],
        ['mkdir', '-p', 'bin']
      ],
      go: [
        ['go', 'mod', 'init', 'workspace']
      ],
      rust: [
        ['cargo', 'init', '--name', 'workspace']
      ]
    };

    return commands[language.toLowerCase()] || [];
  }

  private getExecutionFilename(language: string): string {
    const extensions: { [key: string]: string } = {
      javascript: 'main.js',
      typescript: 'main.ts',
      python: 'main.py',
      java: 'Main.java',
      go: 'main.go',
      rust: 'main.rs',
      cpp: 'main.cpp',
      c: 'main.c',
      csharp: 'Program.cs',
      php: 'main.php',
      ruby: 'main.rb',
      shell: 'main.sh',
      bash: 'main.sh'
    };

    return extensions[language.toLowerCase()] || 'main.txt';
  }

  private getExecutionCommand(language: string, request: ExecutionRequest): string[] {
    const filename = this.getExecutionFilename(language);
    
    const commands: { [key: string]: string[] } = {
      javascript: ['node', filename],
      typescript: ['npx', 'ts-node', filename],
      python: ['python', filename],
      java: ['sh', '-c', `javac ${filename} && java ${filename.replace('.java', '')}`],
      go: ['go', 'run', filename],
      rust: ['sh', '-c', `rustc ${filename} && ./${filename.replace('.rs', '')}`],
      cpp: ['sh', '-c', `g++ -o main ${filename} && ./main`],
      c: ['sh', '-c', `gcc -o main ${filename} && ./main`],
      csharp: ['dotnet', 'run'],
      php: ['php', filename],
      ruby: ['ruby', filename],
      shell: ['sh', filename],
      bash: ['bash', filename]
    };

    return commands[language.toLowerCase()] || ['cat', filename];
  }

  private calculateComplexity(code: string, language: string): number {
    // Simple complexity calculation based on control structures
    const controlStructures = [
      'if', 'else', 'elif', 'while', 'for', 'switch', 'case',
      'try', 'catch', 'finally', 'function', 'def', 'class'
    ];

    let complexity = 1; // Base complexity
    const lines = code.toLowerCase().split('\n');

    for (const line of lines) {
      for (const structure of controlStructures) {
        if (line.includes(structure)) {
          complexity++;
        }
      }
    }

    return complexity;
  }

  private extractDependencies(code: string, language: string): string[] {
    const dependencies: string[] = [];
    const lines = code.split('\n');

    const patterns: { [key: string]: RegExp[] } = {
      javascript: [/import\s+.*\s+from\s+['"]([^'"]+)['"]/g, /require\(['"]([^'"]+)['"]\)/g],
      typescript: [/import\s+.*\s+from\s+['"]([^'"]+)['"]/g, /require\(['"]([^'"]+)['"]\)/g],
      python: [/import\s+([^\s]+)/g, /from\s+([^\s]+)\s+import/g],
      java: [/import\s+([^;]+);/g],
      go: [/import\s+['"]([^'"]+)['"]/g],
      rust: [/use\s+([^;]+);/g],
      cpp: [/#include\s*[<"]([^>"]+)[>"]/g],
      c: [/#include\s*[<"]([^>"]+)[>"]/g]
    };

    const langPatterns = patterns[language.toLowerCase()] || [];

    for (const line of lines) {
      for (const pattern of langPatterns) {
        let match;
        while ((match = pattern.exec(line)) !== null) {
          dependencies.push(match[1]);
        }
      }
    }

    return [...new Set(dependencies)]; // Remove duplicates
  }

  private generateSuggestions(code: string, language: string, complexity: number): string[] {
    const suggestions: string[] = [];

    if (complexity > 10) {
      suggestions.push('Consider breaking down complex functions into smaller ones');
    }

    if (code.length > 1000) {
      suggestions.push('Consider splitting large code blocks into multiple files');
    }

    // Language-specific suggestions
    if (language === 'javascript' || language === 'typescript') {
      if (!code.includes('const') && !code.includes('let')) {
        suggestions.push('Consider using const/let instead of var for better scoping');
      }
    }

    if (language === 'python') {
      if (!code.includes('def ') && code.length > 100) {
        suggestions.push('Consider organizing code into functions');
      }
    }

    return suggestions;
  }

  private startSessionMonitoring(): void {
    setInterval(async () => {
      try {
        // Check for expired sessions
        const expiredSessions = await this.sessionRepository.findExpiredSessions();
        
        for (const session of expiredSessions) {
          try {
            await this.terminateSession(session.id);
            logger.info('Expired session terminated', { sessionId: session.id });
          } catch (error) {
            logger.error('Failed to terminate expired session', {
              sessionId: session.id,
              error: (error as Error).message
            });
          }
        }

        // Update resource usage for active sessions
        for (const [sessionId, session] of this.activeSessions) {
          if (session.status === 'running') {
            try {
              const containerInfo = await this.containerService.getContainerInfo(sessionId);
              if (containerInfo?.stats) {
                await this.sessionRepository.update(sessionId, {
                  metadata: {
                    ...session.metadata,
                    resources: {
                      cpuUsage: containerInfo.stats.cpuUsage,
                      memoryUsage: containerInfo.stats.memoryUsage,
                      diskUsage: 0, // TODO: Calculate disk usage
                      networkIn: containerInfo.stats.networkIn,
                      networkOut: containerInfo.stats.networkOut,
                      lastUpdated: new Date()
                    }
                  }
                });
              }
            } catch (error) {
              // Session might have been terminated
            }
          }
        }
      } catch (error) {
        logger.error('Session monitoring error', error);
      }
    }, config.monitoring.metricsInterval);
  }
}