import Bull, { Queue, Job } from 'bull';
import { Task } from '../models/Task';
import { config } from '../config';
import { logger } from '@devagent/shared';

export interface QueueJob {
  taskId: string;
  task: Task;
  priority: number;
  attempts: number;
}

export class QueueService {
  private taskQueue: Queue<QueueJob>;
  private processingQueue: Queue<QueueJob>;

  constructor() {
    // Initialize task queue
    this.taskQueue = new Bull('task-queue', {
      redis: config.queue.redis,
      defaultJobOptions: config.queue.defaultJobOptions
    });

    // Initialize processing queue for high-priority tasks
    this.processingQueue = new Bull('processing-queue', {
      redis: config.queue.redis,
      defaultJobOptions: {
        ...config.queue.defaultJobOptions,
        priority: 1
      }
    });

    this.setupQueueEvents();
  }

  async addTask(task: Task): Promise<void> {
    const priority = this.getPriority(task.priority);
    const jobData: QueueJob = {
      taskId: task.id,
      task,
      priority,
      attempts: 0
    };

    const queue = priority > 5 ? this.processingQueue : this.taskQueue;
    
    await queue.add('process-task', jobData, {
      priority,
      delay: this.getDelay(task),
      attempts: task.metadata.maxRetries,
      backoff: {
        type: 'exponential',
        delay: 2000
      },
      removeOnComplete: 100,
      removeOnFail: 50
    });

    logger.info('Task added to queue', {
      taskId: task.id,
      priority: task.priority,
      queuePriority: priority,
      queue: queue.name
    });
  }

  async removeTask(taskId: string): Promise<boolean> {
    try {
      // Try to remove from both queues
      const taskJobs = await this.taskQueue.getJobs(['waiting', 'delayed']);
      const processingJobs = await this.processingQueue.getJobs(['waiting', 'delayed']);
      
      const allJobs = [...taskJobs, ...processingJobs];
      const job = allJobs.find(j => j.data.taskId === taskId);

      if (job) {
        await job.remove();
        logger.info('Task removed from queue', { taskId });
        return true;
      }

      return false;
    } catch (error) {
      logger.error('Error removing task from queue', {
        taskId,
        error: (error as Error).message
      });
      return false;
    }
  }

  async getQueueStats(): Promise<{
    taskQueue: any;
    processingQueue: any;
  }> {
    const [taskStats, processingStats] = await Promise.all([
      this.getQueueStatistics(this.taskQueue),
      this.getQueueStatistics(this.processingQueue)
    ]);

    return {
      taskQueue: taskStats,
      processingQueue: processingStats
    };
  }

  async pauseQueue(queueName: 'task' | 'processing'): Promise<void> {
    const queue = queueName === 'task' ? this.taskQueue : this.processingQueue;
    await queue.pause();
    logger.info(`Queue paused: ${queueName}`);
  }

  async resumeQueue(queueName: 'task' | 'processing'): Promise<void> {
    const queue = queueName === 'task' ? this.taskQueue : this.processingQueue;
    await queue.resume();
    logger.info(`Queue resumed: ${queueName}`);
  }

  async retryFailedJobs(queueName: 'task' | 'processing'): Promise<number> {
    const queue = queueName === 'task' ? this.taskQueue : this.processingQueue;
    const failedJobs = await queue.getJobs(['failed']);
    
    let retriedCount = 0;
    for (const job of failedJobs) {
      try {
        await job.retry();
        retriedCount++;
      } catch (error) {
        logger.error('Error retrying job', {
          jobId: job.id,
          error: (error as Error).message
        });
      }
    }

    logger.info(`Retried ${retriedCount} failed jobs in ${queueName} queue`);
    return retriedCount;
  }

  async cleanQueue(queueName: 'task' | 'processing', grace: number = 5000): Promise<void> {
    const queue = queueName === 'task' ? this.taskQueue : this.processingQueue;
    
    await queue.clean(grace, 'completed');
    await queue.clean(grace, 'failed');
    
    logger.info(`Cleaned ${queueName} queue`);
  }

  async getJobById(jobId: string): Promise<Job<QueueJob> | null> {
    try {
      const taskJob = await this.taskQueue.getJob(jobId);
      if (taskJob) return taskJob;

      const processingJob = await this.processingQueue.getJob(jobId);
      return processingJob || null;
    } catch (error) {
      logger.error('Error getting job by ID', {
        jobId,
        error: (error as Error).message
      });
      return null;
    }
  }

  async getJobsByTask(taskId: string): Promise<Job<QueueJob>[]> {
    try {
      const taskJobs = await this.taskQueue.getJobs(['waiting', 'active', 'delayed', 'completed', 'failed']);
      const processingJobs = await this.processingQueue.getJobs(['waiting', 'active', 'delayed', 'completed', 'failed']);
      
      const allJobs = [...taskJobs, ...processingJobs];
      return allJobs.filter(job => job.data.taskId === taskId);
    } catch (error) {
      logger.error('Error getting jobs by task', {
        taskId,
        error: (error as Error).message
      });
      return [];
    }
  }

  async close(): Promise<void> {
    await Promise.all([
      this.taskQueue.close(),
      this.processingQueue.close()
    ]);
    logger.info('Queue service closed');
  }

  private setupQueueEvents(): void {
    // Task queue events
    this.taskQueue.on('completed', (job: Job<QueueJob>) => {
      logger.info('Task queue job completed', {
        jobId: job.id,
        taskId: job.data.taskId
      });
    });

    this.taskQueue.on('failed', (job: Job<QueueJob>, err: Error) => {
      logger.error('Task queue job failed', {
        jobId: job.id,
        taskId: job.data.taskId,
        error: err.message,
        attempts: job.attemptsMade
      });
    });

    this.taskQueue.on('stalled', (job: Job<QueueJob>) => {
      logger.warn('Task queue job stalled', {
        jobId: job.id,
        taskId: job.data.taskId
      });
    });

    // Processing queue events
    this.processingQueue.on('completed', (job: Job<QueueJob>) => {
      logger.info('Processing queue job completed', {
        jobId: job.id,
        taskId: job.data.taskId
      });
    });

    this.processingQueue.on('failed', (job: Job<QueueJob>, err: Error) => {
      logger.error('Processing queue job failed', {
        jobId: job.id,
        taskId: job.data.taskId,
        error: err.message,
        attempts: job.attemptsMade
      });
    });

    this.processingQueue.on('stalled', (job: Job<QueueJob>) => {
      logger.warn('Processing queue job stalled', {
        jobId: job.id,
        taskId: job.data.taskId
      });
    });

    // Global error handling
    this.taskQueue.on('error', (error: Error) => {
      logger.error('Task queue error', { error: error.message });
    });

    this.processingQueue.on('error', (error: Error) => {
      logger.error('Processing queue error', { error: error.message });
    });
  }

  private async getQueueStatistics(queue: Queue): Promise<any> {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      queue.getWaiting(),
      queue.getActive(),
      queue.getCompleted(),
      queue.getFailed(),
      queue.getDelayed()
    ]);

    return {
      name: queue.name,
      waiting: waiting.length,
      active: active.length,
      completed: completed.length,
      failed: failed.length,
      delayed: delayed.length,
      total: waiting.length + active.length + completed.length + failed.length + delayed.length
    };
  }

  private getPriority(taskPriority: string): number {
    const priorityMap: Record<string, number> = {
      urgent: 10,
      high: 7,
      medium: 5,
      low: 2
    };

    return priorityMap[taskPriority] || 5;
  }

  private getDelay(task: Task): number {
    // If task has a due date in the future, delay until closer to due date
    if (task.dueDate) {
      const now = new Date();
      const dueTime = task.dueDate.getTime();
      const currentTime = now.getTime();
      
      if (dueTime > currentTime) {
        // Start processing 1 hour before due date for urgent tasks
        // 2 hours for high priority, 4 hours for medium, 8 hours for low
        const leadTimeMap: Record<string, number> = {
          urgent: 60 * 60 * 1000,      // 1 hour
          high: 2 * 60 * 60 * 1000,    // 2 hours
          medium: 4 * 60 * 60 * 1000,  // 4 hours
          low: 8 * 60 * 60 * 1000      // 8 hours
        };

        const leadTime = leadTimeMap[task.priority] || leadTimeMap.medium;
        const delay = Math.max(0, dueTime - currentTime - leadTime);
        
        return delay;
      }
    }

    return 0; // No delay
  }
}