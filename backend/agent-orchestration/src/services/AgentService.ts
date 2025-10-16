import { AgentRepository, Agent, CreateAgentData, UpdateAgentData, AgentType, AgentStatus } from '../models/Agent';
import { TaskRepository, Task } from '../models/Task';
import { logger } from '@devagent/shared';
import { config } from '../config';

export class AgentService {
  private agentRepository: AgentRepository;
  private taskRepository: TaskRepository;
  private heartbeatIntervals: Map<string, NodeJS.Timeout> = new Map();

  constructor(agentRepository: AgentRepository, taskRepository: TaskRepository) {
    this.agentRepository = agentRepository;
    this.taskRepository = taskRepository;
    
    // Start cleanup interval
    this.startCleanupInterval();
  }

  async createAgent(data: CreateAgentData): Promise<Agent> {
    // Validate agent name uniqueness within tenant
    const existingAgents = await this.agentRepository.findByTenant(data.tenantId, 1, 100, {
      search: data.name
    });

    const nameExists = existingAgents.agents.some(agent => 
      agent.name.toLowerCase() === data.name.toLowerCase()
    );

    if (nameExists) {
      throw new Error('Agent name already exists in this tenant');
    }

    const agent = await this.agentRepository.create(data);

    // Start heartbeat monitoring
    this.startHeartbeatMonitoring(agent.id);

    logger.info('Agent created', {
      agentId: agent.id,
      name: agent.name,
      type: agent.type,
      tenantId: agent.tenantId,
      ownerId: agent.ownerId
    });

    return agent;
  }

  async getAgent(id: string, userId: string, tenantId: string): Promise<Agent | null> {
    const agent = await this.agentRepository.findById(id);
    
    if (!agent) {
      return null;
    }

    // Check access permissions
    if (!this.hasAgentAccess(agent, userId, tenantId)) {
      throw new Error('Access denied to this agent');
    }

    return agent;
  }

  async updateAgent(id: string, data: UpdateAgentData, userId: string, tenantId: string): Promise<Agent | null> {
    const agent = await this.agentRepository.findById(id);
    
    if (!agent) {
      throw new Error('Agent not found');
    }

    // Check write permissions
    if (!this.hasAgentWriteAccess(agent, userId, tenantId)) {
      throw new Error('Access denied to modify this agent');
    }

    // Validate name uniqueness if name is being updated
    if (data.name && data.name !== agent.name) {
      const existingAgents = await this.agentRepository.findByTenant(tenantId, 1, 100, {
        search: data.name
      });

      const nameExists = existingAgents.agents.some(existingAgent => 
        existingAgent.name.toLowerCase() === data.name.toLowerCase() && existingAgent.id !== id
      );

      if (nameExists) {
        throw new Error('Agent name already exists in this tenant');
      }
    }

    const updatedAgent = await this.agentRepository.update(id, data);

    if (updatedAgent) {
      logger.info('Agent updated', {
        agentId: id,
        updates: Object.keys(data),
        userId
      });
    }

    return updatedAgent;
  }

  async deleteAgent(id: string, userId: string, tenantId: string): Promise<boolean> {
    const agent = await this.agentRepository.findById(id);
    
    if (!agent) {
      throw new Error('Agent not found');
    }

    // Only owner can delete agent
    if (agent.ownerId !== userId || agent.tenantId !== tenantId) {
      throw new Error('Only agent owner can delete the agent');
    }

    // Check if agent has active tasks
    const activeTasks = await this.taskRepository.findTasksByAgent(id, 'in_progress');
    if (activeTasks.length > 0) {
      throw new Error('Cannot delete agent with active tasks');
    }

    // Stop heartbeat monitoring
    this.stopHeartbeatMonitoring(id);

    const deleted = await this.agentRepository.delete(id);

    if (deleted) {
      logger.info('Agent deleted', {
        agentId: id,
        name: agent.name,
        userId
      });
    }

    return deleted;
  }

  async assignTask(agentId: string, taskId: string, assignedBy: string): Promise<boolean> {
    const agent = await this.agentRepository.findById(agentId);
    const task = await this.taskRepository.findById(taskId);

    if (!agent || !task) {
      throw new Error('Agent or task not found');
    }

    if (agent.status !== 'idle') {
      throw new Error('Agent is not available for task assignment');
    }

    if (task.status !== 'pending' && task.status !== 'queued') {
      throw new Error('Task is not available for assignment');
    }

    // Check if agent has required capabilities
    const requiredCapabilities = this.getRequiredCapabilities(task.type);
    const hasCapabilities = this.agentHasCapabilities(agent, requiredCapabilities);

    if (!hasCapabilities) {
      throw new Error('Agent does not have required capabilities for this task');
    }

    // Update task assignment
    await this.taskRepository.update(taskId, {
      status: 'assigned',
      assignedAgentId: agentId,
      assignedBy
    });

    // Update agent status and current task
    await this.agentRepository.update(agentId, {
      status: 'busy'
    });

    await this.agentRepository.setCurrentTask(agentId, taskId);

    logger.info('Task assigned to agent', {
      agentId,
      taskId,
      assignedBy
    });

    return true;
  }

  async unassignTask(agentId: string, taskId: string): Promise<boolean> {
    const agent = await this.agentRepository.findById(agentId);
    const task = await this.taskRepository.findById(taskId);

    if (!agent || !task) {
      throw new Error('Agent or task not found');
    }

    if (task.assignedAgentId !== agentId) {
      throw new Error('Task is not assigned to this agent');
    }

    // Update task status
    await this.taskRepository.update(taskId, {
      status: 'pending',
      assignedAgentId: null,
      assignedBy: null
    });

    // Update agent status
    await this.agentRepository.update(agentId, {
      status: 'idle'
    });

    await this.agentRepository.setCurrentTask(agentId, null);

    logger.info('Task unassigned from agent', {
      agentId,
      taskId
    });

    return true;
  }

  async findAvailableAgent(
    tenantId: string,
    taskType: string,
    requiredCapabilities?: string[]
  ): Promise<Agent | null> {
    const capabilities = requiredCapabilities || this.getRequiredCapabilities(taskType);
    const agents = await this.agentRepository.findAvailableAgents(tenantId, capabilities);

    if (agents.length === 0) {
      return null;
    }

    // Return the best available agent based on performance metrics
    return agents[0];
  }

  async updateAgentStatus(id: string, status: AgentStatus): Promise<void> {
    await this.agentRepository.update(id, { status });
    
    logger.debug('Agent status updated', {
      agentId: id,
      status
    });
  }

  async heartbeat(id: string): Promise<void> {
    await this.agentRepository.updateHeartbeat(id);
    
    // Reset heartbeat monitoring
    this.resetHeartbeatMonitoring(id);
  }

  async getAgentPerformance(id: string): Promise<any> {
    const agent = await this.agentRepository.findById(id);
    
    if (!agent) {
      throw new Error('Agent not found');
    }

    const tasks = await this.taskRepository.findTasksByAgent(id);
    
    const completedTasks = tasks.filter(task => task.status === 'completed');
    const failedTasks = tasks.filter(task => task.status === 'failed');
    
    const totalTasks = tasks.length;
    const successRate = totalTasks > 0 ? (completedTasks.length / totalTasks) * 100 : 0;
    
    const averageTaskTime = completedTasks.length > 0 
      ? completedTasks.reduce((sum, task) => {
          if (task.startedAt && task.completedAt) {
            return sum + (task.completedAt.getTime() - task.startedAt.getTime());
          }
          return sum;
        }, 0) / completedTasks.length
      : 0;

    return {
      agentId: id,
      totalTasks,
      completedTasks: completedTasks.length,
      failedTasks: failedTasks.length,
      successRate,
      averageTaskTime,
      currentStatus: agent.status,
      lastHeartbeat: agent.lastHeartbeat,
      performance: agent.metadata.performance
    };
  }

  async getAgentStats(tenantId: string): Promise<any> {
    return this.agentRepository.getAgentStats(tenantId);
  }

  getAgentRepository(): AgentRepository {
    return this.agentRepository;
  }

  private startHeartbeatMonitoring(agentId: string): void {
    const interval = setInterval(async () => {
      try {
        const agent = await this.agentRepository.findById(agentId);
        
        if (!agent) {
          this.stopHeartbeatMonitoring(agentId);
          return;
        }

        const now = new Date();
        const lastHeartbeat = agent.lastHeartbeat || agent.createdAt;
        const timeSinceHeartbeat = now.getTime() - lastHeartbeat.getTime();

        if (timeSinceHeartbeat > config.agent.maxIdleTime) {
          // Mark agent as offline
          await this.agentRepository.update(agentId, { status: 'offline' });
          
          // Unassign any active tasks
          if (agent.currentTaskId) {
            await this.unassignTask(agentId, agent.currentTaskId);
          }

          logger.warn('Agent marked as offline due to missed heartbeat', {
            agentId,
            timeSinceHeartbeat
          });
        }
      } catch (error) {
        logger.error('Error in heartbeat monitoring', {
          agentId,
          error: (error as Error).message
        });
      }
    }, config.agent.heartbeatInterval);

    this.heartbeatIntervals.set(agentId, interval);
  }

  private stopHeartbeatMonitoring(agentId: string): void {
    const interval = this.heartbeatIntervals.get(agentId);
    if (interval) {
      clearInterval(interval);
      this.heartbeatIntervals.delete(agentId);
    }
  }

  private resetHeartbeatMonitoring(agentId: string): void {
    this.stopHeartbeatMonitoring(agentId);
    this.startHeartbeatMonitoring(agentId);
  }

  private startCleanupInterval(): void {
    setInterval(async () => {
      try {
        // Clean up offline agents and reassign their tasks
        await this.cleanupOfflineAgents();
      } catch (error) {
        logger.error('Error in cleanup interval', error);
      }
    }, config.agent.cleanupInterval);
  }

  private async cleanupOfflineAgents(): Promise<void> {
    // This would be implemented to handle cleanup of offline agents
    // and reassignment of their tasks
  }

  private hasAgentAccess(agent: Agent, userId: string, tenantId: string): boolean {
    // Check tenant access
    if (agent.tenantId !== tenantId) {
      return false;
    }

    // Owner always has access
    if (agent.ownerId === userId) {
      return true;
    }

    // For now, all users in the same tenant can view agents
    // This can be extended with more granular permissions
    return true;
  }

  private hasAgentWriteAccess(agent: Agent, userId: string, tenantId: string): boolean {
    // Check tenant access
    if (agent.tenantId !== tenantId) {
      return false;
    }

    // Only owner can modify agent
    return agent.ownerId === userId;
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