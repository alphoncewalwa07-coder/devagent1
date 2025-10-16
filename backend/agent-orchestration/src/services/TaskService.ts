import { TaskRepository, Task, CreateTaskData, UpdateTaskData, TaskFilter, TaskStatus } from '../models/Task';
import { AgentRepository, Agent } from '../models/Agent';
import { QueueService } from './QueueService';
import { AIService } from './AIService';
import { logger } from '@devagent/shared';
import { config } from '../config';

export class TaskService {
  private taskRepository: TaskRepository;
  private agentRepository: AgentRepository;
  private queueService: QueueService;
  private aiService: AIService;

  constructor(
    taskRepository: TaskRepository,
    agentRepository: AgentRepository,
    queueService: QueueService,
    aiService: AIService
  ) {
    this.taskRepository = taskRepository;
    this.agentRepository = agentRepository;
    this.queueService = queueService;
    this.aiService = aiService;
  }

  async createTask(data: CreateTaskData): Promise<Task> {
    const task = await this.taskRepository.create(data);

    // Add task to queue for processing
    await this.queueService.addTask(task);

    logger.info('Task created and queued', {
      taskId: task.id,
      title: task.title,
      type: task.type,
      priority: task.priority,
      tenantId: task.tenantId,
      createdBy: task.createdBy
    });

    return task;
  }

  async getTask(id: string, userId: string, tenantId: string): Promise<Task | null> {
    const task = await this.taskRepository.findById(id);
    
    if (!task) {
      return null;
    }

    // Check access permissions
    if (!this.hasTaskAccess(task, userId, tenantId)) {
      throw new Error('Access denied to this task');
    }

    return task;
  }

  async updateTask(id: string, data: UpdateTaskData, userId: string, tenantId: string): Promise<Task | null> {
    const task = await this.taskRepository.findById(id);
    
    if (!task) {
      throw new Error('Task not found');
    }

    // Check write permissions
    if (!this.hasTaskWriteAccess(task, userId, tenantId)) {
      throw new Error('Access denied to modify this task');
    }

    const updatedTask = await this.taskRepository.update(id, data);

    if (updatedTask) {
      logger.info('Task updated', {
        taskId: id,
        updates: Object.keys(data),
        userId
      });

      // If status changed to completed or failed, update agent status
      if (data.status === 'completed' || data.status === 'failed') {
        await this.handleTaskCompletion(updatedTask);
      }
    }

    return updatedTask;
  }

  async deleteTask(id: string, userId: string, tenantId: string): Promise<boolean> {
    const task = await this.taskRepository.findById(id);
    
    if (!task) {
      throw new Error('Task not found');
    }

    // Only creator or admin can delete task
    if (task.createdBy !== userId || task.tenantId !== tenantId) {
      throw new Error('Only task creator can delete the task');
    }

    // Cannot delete task that is in progress
    if (task.status === 'in_progress') {
      throw new Error('Cannot delete task that is in progress');
    }

    // Remove from queue if still queued
    if (task.status === 'queued' || task.status === 'pending') {
      await this.queueService.removeTask(id);
    }

    const deleted = await this.taskRepository.delete(id);

    if (deleted) {
      logger.info('Task deleted', {
        taskId: id,
        title: task.title,
        userId
      });
    }

    return deleted;
  }

  async assignTaskToAgent(taskId: string, agentId: string, assignedBy: string): Promise<boolean> {
    const task = await this.taskRepository.findById(taskId);
    const agent = await this.agentRepository.findById(agentId);

    if (!task || !agent) {
      throw new Error('Task or agent not found');
    }

    if (task.status !== 'pending' && task.status !== 'queued') {
      throw new Error('Task is not available for assignment');
    }

    if (agent.status !== 'idle') {
      throw new Error('Agent is not available');
    }

    // Check if agent has required capabilities
    const requiredCapabilities = this.getRequiredCapabilities(task.type);
    if (!this.agentHasCapabilities(agent, requiredCapabilities)) {
      throw new Error('Agent does not have required capabilities');
    }

    // Update task
    await this.taskRepository.update(taskId, {
      status: 'assigned',
      assignedAgentId: agentId,
      assignedBy
    });

    // Update agent
    await this.agentRepository.update(agentId, { status: 'busy' });
    await this.agentRepository.setCurrentTask(agentId, taskId);

    // Remove from queue
    await this.queueService.removeTask(taskId);

    logger.info('Task assigned to agent', {
      taskId,
      agentId,
      assignedBy
    });

    return true;
  }

  async startTask(taskId: string, agentId: string): Promise<boolean> {
    const task = await this.taskRepository.findById(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (task.assignedAgentId !== agentId) {
      throw new Error('Task is not assigned to this agent');
    }

    if (task.status !== 'assigned') {
      throw new Error('Task is not ready to start');
    }

    await this.taskRepository.update(taskId, {
      status: 'in_progress',
      startedAt: new Date()
    });

    logger.info('Task started', {
      taskId,
      agentId
    });

    return true;
  }

  async completeTask(taskId: string, agentId: string, output: any): Promise<boolean> {
    const task = await this.taskRepository.findById(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (task.assignedAgentId !== agentId) {
      throw new Error('Task is not assigned to this agent');
    }

    if (task.status !== 'in_progress') {
      throw new Error('Task is not in progress');
    }

    const completedAt = new Date();
    const executionTime = task.startedAt 
      ? completedAt.getTime() - task.startedAt.getTime()
      : 0;

    await this.taskRepository.update(taskId, {
      status: 'completed',
      output,
      completedAt,
      metadata: {
        ...task.metadata,
        actualDuration: executionTime
      }
    });

    // Update agent performance metrics
    await this.updateAgentPerformance(agentId, true, executionTime);

    // Free up the agent
    await this.agentRepository.update(agentId, { status: 'idle' });
    await this.agentRepository.setCurrentTask(agentId, null);

    logger.info('Task completed', {
      taskId,
      agentId,
      executionTime
    });

    return true;
  }

  async failTask(taskId: string, agentId: string, error: string): Promise<boolean> {
    const task = await this.taskRepository.findById(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (task.assignedAgentId !== agentId) {
      throw new Error('Task is not assigned to this agent');
    }

    const shouldRetry = task.metadata.retryCount < task.metadata.maxRetries;

    if (shouldRetry) {
      // Increment retry count and requeue
      await this.taskRepository.incrementRetryCount(taskId);
      await this.taskRepository.update(taskId, {
        status: 'pending',
        assignedAgentId: null,
        assignedBy: null,
        output: {
          error,
          retryAttempt: task.metadata.retryCount + 1
        }
      });

      // Add back to queue
      const updatedTask = await this.taskRepository.findById(taskId);
      if (updatedTask) {
        await this.queueService.addTask(updatedTask);
      }

      logger.info('Task failed, retrying', {
        taskId,
        agentId,
        error,
        retryCount: task.metadata.retryCount + 1
      });
    } else {
      // Mark as permanently failed
      await this.taskRepository.update(taskId, {
        status: 'failed',
        completedAt: new Date(),
        output: {
          error,
          finalFailure: true
        }
      });

      logger.error('Task permanently failed', {
        taskId,
        agentId,
        error,
        retryCount: task.metadata.retryCount
      });
    }

    // Update agent performance metrics
    await this.updateAgentPerformance(agentId, false, 0);

    // Free up the agent
    await this.agentRepository.update(agentId, { status: 'idle' });
    await this.agentRepository.setCurrentTask(agentId, null);

    return true;
  }

  async cancelTask(taskId: string, userId: string, tenantId: string): Promise<boolean> {
    const task = await this.taskRepository.findById(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (!this.hasTaskWriteAccess(task, userId, tenantId)) {
      throw new Error('Access denied to cancel this task');
    }

    if (task.status === 'completed' || task.status === 'failed') {
      throw new Error('Cannot cancel completed or failed task');
    }

    // If task is assigned to an agent, free up the agent
    if (task.assignedAgentId) {
      await this.agentRepository.update(task.assignedAgentId, { status: 'idle' });
      await this.agentRepository.setCurrentTask(task.assignedAgentId, null);
    }

    // Remove from queue if queued
    if (task.status === 'queued' || task.status === 'pending') {
      await this.queueService.removeTask(taskId);
    }

    await this.taskRepository.update(taskId, {
      status: 'cancelled',
      completedAt: new Date()
    });

    logger.info('Task cancelled', {
      taskId,
      userId
    });

    return true;
  }

  async executeTask(task: Task, agent: Agent): Promise<any> {
    try {
      // Start the task
      await this.startTask(task.id, agent.id);

      // Execute using AI service
      const result = await this.aiService.executeTask(task, agent);

      // Complete the task
      await this.completeTask(task.id, agent.id, result);

      return result;
    } catch (error) {
      // Fail the task
      await this.failTask(task.id, agent.id, (error as Error).message);
      throw error;
    }
  }

  async getTaskStats(tenantId: string): Promise<any> {
    return this.taskRepository.getTaskStats(tenantId);
  }

  async findOverdueTasks(): Promise<Task[]> {
    return this.taskRepository.findOverdueTasks();
  }

  async processTaskQueue(): Promise<void> {
    const pendingTasks = await this.taskRepository.findPendingTasks(10);

    for (const task of pendingTasks) {
      try {
        // Find available agent
        const agent = await this.findAvailableAgent(task);

        if (agent) {
          // Assign and execute task
          await this.assignTaskToAgent(task.id, agent.id, 'system');
          
          // Execute task asynchronously
          this.executeTask(task, agent).catch(error => {
            logger.error('Task execution failed', {
              taskId: task.id,
              agentId: agent.id,
              error: error.message
            });
          });
        } else {
          // No available agent, keep in queue
          await this.taskRepository.update(task.id, { status: 'queued' });
        }
      } catch (error) {
        logger.error('Error processing task from queue', {
          taskId: task.id,
          error: (error as Error).message
        });
      }
    }
  }

  getTaskRepository(): TaskRepository {
    return this.taskRepository;
  }

  private async findAvailableAgent(task: Task): Promise<Agent | null> {
    const requiredCapabilities = this.getRequiredCapabilities(task.type);
    const agents = await this.agentRepository.findAvailableAgents(
      task.tenantId,
      requiredCapabilities
    );

    return agents.length > 0 ? agents[0] : null;
  }

  private async handleTaskCompletion(task: Task): Promise<void> {
    if (task.assignedAgentId) {
      // Free up the agent
      await this.agentRepository.update(task.assignedAgentId, { status: 'idle' });
      await this.agentRepository.setCurrentTask(task.assignedAgentId, null);
    }
  }

  private async updateAgentPerformance(agentId: string, success: boolean, executionTime: number): Promise<void> {
    const agent = await this.agentRepository.findById(agentId);
    
    if (!agent) {
      return;
    }

    const performance = agent.metadata.performance;
    const newTasksCompleted = performance.tasksCompleted + 1;
    const newSuccessRate = success 
      ? ((performance.successRate * performance.tasksCompleted) + 100) / newTasksCompleted
      : (performance.successRate * performance.tasksCompleted) / newTasksCompleted;
    
    const newAverageTaskTime = executionTime > 0
      ? ((performance.averageTaskTime * performance.tasksCompleted) + executionTime) / newTasksCompleted
      : performance.averageTaskTime;

    await this.agentRepository.update(agentId, {
      metadata: {
        ...agent.metadata,
        performance: {
          tasksCompleted: newTasksCompleted,
          successRate: newSuccessRate,
          averageTaskTime: newAverageTaskTime,
          lastTaskCompletedAt: new Date()
        }
      }
    });
  }

  private hasTaskAccess(task: Task, userId: string, tenantId: string): boolean {
    // Check tenant access
    if (task.tenantId !== tenantId) {
      return false;
    }

    // Creator always has access
    if (task.createdBy === userId) {
      return true;
    }

    // For now, all users in the same tenant can view tasks
    // This can be extended with more granular permissions
    return true;
  }

  private hasTaskWriteAccess(task: Task, userId: string, tenantId: string): boolean {
    // Check tenant access
    if (task.tenantId !== tenantId) {
      return false;
    }

    // Creator can modify task
    if (task.createdBy === userId) {
      return true;
    }

    // Assigned agent can update task status
    if (task.assignedAgentId) {
      // This would need to be checked against the agent's owner
      // For now, allowing modification
      return true;
    }

    return false;
  }

  private getRequiredCapabilities(taskType: string): string[] {
    const capabilityMap: Record<string, string[]> = {
      code_generation: ['code_generation'],
      code_review: ['code_review', 'code_analysis'],
      testing: ['test_creation', 'bug_detection'],
      debugging: ['debugging', 'code_analysis'],
      refactoring: ['refactoring', 'code_generation'],
      documentation: ['documentation'],
      deployment: ['deployment', 'infrastructure_management'],
      analysis: ['requirement_analysis'],
      design: ['ui_design', 'ux_optimization'],
      custom: ['general_assistance']
    };

    return capabilityMap[taskType] || ['general_assistance'];
  }

  private agentHasCapabilities(agent: Agent, requiredCapabilities: string[]): boolean {
    const agentCapabilities = agent.capabilities
      .filter(cap => cap.enabled)
      .map(cap => cap.name);

    return requiredCapabilities.every(required => 
      agentCapabilities.includes(required)
    );
  }
}