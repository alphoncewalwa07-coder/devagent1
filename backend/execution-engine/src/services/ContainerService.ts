import Docker from 'dockerode';
import { ExecutionSession, ExecutionConfiguration } from '../models/ExecutionSession';
import { config } from '../config';
import { logger } from '@devagent/shared';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as tar from 'tar-stream';
import { Readable } from 'stream';

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  created: Date;
  ports: any[];
  mounts: any[];
  networkSettings: any;
  stats?: ContainerStats;
}

export interface ContainerStats {
  cpuUsage: number; // percentage
  memoryUsage: number; // bytes
  memoryLimit: number; // bytes
  networkIn: number; // bytes
  networkOut: number; // bytes
  diskRead: number; // bytes
  diskWrite: number; // bytes
  timestamp: Date;
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  duration: number;
}

export interface FileOperation {
  operation: 'create' | 'read' | 'update' | 'delete' | 'list';
  path: string;
  content?: string | Buffer;
  encoding?: string;
}

export class ContainerService {
  private docker: Docker;
  private activeContainers: Map<string, Docker.Container> = new Map();
  private containerStats: Map<string, ContainerStats> = new Map();

  constructor() {
    this.docker = new Docker({
      socketPath: config.docker.socketPath,
      host: config.docker.host,
      port: config.docker.port,
      ca: config.docker.ca,
      cert: config.docker.cert,
      key: config.docker.key,
      timeout: config.docker.timeout,
      version: config.docker.version
    });

    this.startStatsCollection();
    this.startCleanupProcess();
  }

  async createContainer(session: ExecutionSession): Promise<string> {
    try {
      const containerName = `devagent-${session.id}`;
      const workspacePath = this.getWorkspacePath(session.workspaceId);

      // Ensure workspace directory exists
      await fs.ensureDir(workspacePath);

      // Prepare container configuration
      const containerConfig = this.buildContainerConfig(session, containerName, workspacePath);

      // Pull image if not exists
      await this.ensureImage(session.containerImage);

      // Create container
      const container = await this.docker.createContainer(containerConfig);
      const containerId = container.id;

      // Store container reference
      this.activeContainers.set(session.id, container);

      logger.info('Container created', {
        sessionId: session.id,
        containerId,
        image: session.containerImage,
        workspacePath
      });

      return containerId;
    } catch (error) {
      logger.error('Failed to create container', {
        sessionId: session.id,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async startContainer(sessionId: string): Promise<void> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      throw new Error(`Container not found for session ${sessionId}`);
    }

    try {
      await container.start();
      
      // Start collecting stats
      this.startContainerStatsCollection(sessionId, container);

      logger.info('Container started', { sessionId, containerId: container.id });
    } catch (error) {
      logger.error('Failed to start container', {
        sessionId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async stopContainer(sessionId: string, timeout: number = 10): Promise<void> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      return; // Container already removed
    }

    try {
      await container.stop({ t: timeout });
      logger.info('Container stopped', { sessionId, containerId: container.id });
    } catch (error) {
      logger.error('Failed to stop container', {
        sessionId,
        error: (error as Error).message
      });
      // Try to kill if stop fails
      try {
        await container.kill();
        logger.info('Container killed', { sessionId, containerId: container.id });
      } catch (killError) {
        logger.error('Failed to kill container', {
          sessionId,
          error: (killError as Error).message
        });
      }
    }
  }

  async removeContainer(sessionId: string): Promise<void> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      return; // Container already removed
    }

    try {
      // Stop container first
      await this.stopContainer(sessionId);

      // Remove container
      await container.remove({ force: true });
      
      // Clean up references
      this.activeContainers.delete(sessionId);
      this.containerStats.delete(sessionId);

      logger.info('Container removed', { sessionId, containerId: container.id });
    } catch (error) {
      logger.error('Failed to remove container', {
        sessionId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async executeCommand(
    sessionId: string,
    command: string[],
    options: {
      workingDir?: string;
      env?: string[];
      user?: string;
      timeout?: number;
    } = {}
  ): Promise<ExecResult> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      throw new Error(`Container not found for session ${sessionId}`);
    }

    const startTime = Date.now();
    const timeout = options.timeout || config.execution.maxExecutionTime;

    try {
      // Validate command for security
      this.validateCommand(command);

      const exec = await container.exec({
        Cmd: command,
        AttachStdout: true,
        AttachStderr: true,
        WorkingDir: options.workingDir || '/workspace',
        Env: options.env || [],
        User: options.user || 'root'
      });

      const stream = await exec.start({ hijack: true, stdin: false });
      
      let stdout = '';
      let stderr = '';

      // Set up timeout
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Command execution timeout')), timeout);
      });

      // Process output
      const outputPromise = new Promise<ExecResult>((resolve, reject) => {
        container.modem.demuxStream(stream, 
          // stdout
          (chunk: Buffer) => {
            stdout += chunk.toString();
          },
          // stderr
          (chunk: Buffer) => {
            stderr += chunk.toString();
          }
        );

        stream.on('end', async () => {
          try {
            const inspect = await exec.inspect();
            const duration = Date.now() - startTime;
            
            resolve({
              exitCode: inspect.ExitCode || 0,
              stdout,
              stderr,
              duration
            });
          } catch (error) {
            reject(error);
          }
        });

        stream.on('error', reject);
      });

      const result = await Promise.race([outputPromise, timeoutPromise]);

      logger.info('Command executed', {
        sessionId,
        command: command.join(' '),
        exitCode: result.exitCode,
        duration: result.duration
      });

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      logger.error('Command execution failed', {
        sessionId,
        command: command.join(' '),
        duration,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async copyFileToContainer(
    sessionId: string,
    sourcePath: string,
    targetPath: string
  ): Promise<void> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      throw new Error(`Container not found for session ${sessionId}`);
    }

    try {
      const pack = tar.pack();
      const fileName = path.basename(targetPath);
      const fileContent = await fs.readFile(sourcePath);
      
      pack.entry({ name: fileName }, fileContent);
      pack.finalize();

      await container.putArchive(pack, { path: path.dirname(targetPath) });

      logger.info('File copied to container', {
        sessionId,
        sourcePath,
        targetPath
      });
    } catch (error) {
      logger.error('Failed to copy file to container', {
        sessionId,
        sourcePath,
        targetPath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async copyFileFromContainer(
    sessionId: string,
    sourcePath: string,
    targetPath: string
  ): Promise<void> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      throw new Error(`Container not found for session ${sessionId}`);
    }

    try {
      const stream = await container.getArchive({ path: sourcePath });
      const extract = tar.extract();

      extract.on('entry', async (header, stream, next) => {
        if (header.type === 'file') {
          const chunks: Buffer[] = [];
          stream.on('data', (chunk) => chunks.push(chunk));
          stream.on('end', async () => {
            const content = Buffer.concat(chunks);
            await fs.ensureDir(path.dirname(targetPath));
            await fs.writeFile(targetPath, content);
            next();
          });
        } else {
          stream.resume();
          next();
        }
      });

      stream.pipe(extract);

      await new Promise((resolve, reject) => {
        extract.on('finish', resolve);
        extract.on('error', reject);
      });

      logger.info('File copied from container', {
        sessionId,
        sourcePath,
        targetPath
      });
    } catch (error) {
      logger.error('Failed to copy file from container', {
        sessionId,
        sourcePath,
        targetPath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async getContainerInfo(sessionId: string): Promise<ContainerInfo | null> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      return null;
    }

    try {
      const info = await container.inspect();
      const stats = this.containerStats.get(sessionId);

      return {
        id: info.Id,
        name: info.Name,
        image: info.Config.Image,
        status: info.State.Status,
        state: info.State.Status,
        created: new Date(info.Created),
        ports: info.NetworkSettings.Ports,
        mounts: info.Mounts,
        networkSettings: info.NetworkSettings,
        stats
      };
    } catch (error) {
      logger.error('Failed to get container info', {
        sessionId,
        error: (error as Error).message
      });
      return null;
    }
  }

  async getContainerLogs(
    sessionId: string,
    options: {
      stdout?: boolean;
      stderr?: boolean;
      tail?: number;
      since?: Date;
    } = {}
  ): Promise<string> {
    const container = this.activeContainers.get(sessionId);
    if (!container) {
      throw new Error(`Container not found for session ${sessionId}`);
    }

    try {
      const logOptions: any = {
        stdout: options.stdout !== false,
        stderr: options.stderr !== false,
        tail: options.tail || 100
      };

      if (options.since) {
        logOptions.since = Math.floor(options.since.getTime() / 1000);
      }

      const stream = await container.logs(logOptions);
      return stream.toString();
    } catch (error) {
      logger.error('Failed to get container logs', {
        sessionId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async listContainers(): Promise<ContainerInfo[]> {
    try {
      const containers = await this.docker.listContainers({ all: true });
      
      return containers
        .filter(container => container.Names.some(name => name.includes('devagent-')))
        .map(container => ({
          id: container.Id,
          name: container.Names[0],
          image: container.Image,
          status: container.Status,
          state: container.State,
          created: new Date(container.Created * 1000),
          ports: container.Ports,
          mounts: container.Mounts,
          networkSettings: container.NetworkSettings
        }));
    } catch (error) {
      logger.error('Failed to list containers', error);
      throw error;
    }
  }

  async cleanupExpiredContainers(): Promise<number> {
    let cleanedCount = 0;

    try {
      const containers = await this.docker.listContainers({ all: true });
      const now = Date.now();
      const maxAge = config.execution.maxContainerAge;

      for (const containerInfo of containers) {
        if (!containerInfo.Names.some(name => name.includes('devagent-'))) {
          continue;
        }

        const age = now - (containerInfo.Created * 1000);
        if (age > maxAge) {
          try {
            const container = this.docker.getContainer(containerInfo.Id);
            await container.remove({ force: true });
            cleanedCount++;
            
            logger.info('Expired container cleaned up', {
              containerId: containerInfo.Id,
              age: Math.floor(age / 1000 / 60) // minutes
            });
          } catch (error) {
            logger.error('Failed to cleanup expired container', {
              containerId: containerInfo.Id,
              error: (error as Error).message
            });
          }
        }
      }
    } catch (error) {
      logger.error('Failed to cleanup expired containers', error);
    }

    return cleanedCount;
  }

  private buildContainerConfig(
    session: ExecutionSession,
    containerName: string,
    workspacePath: string
  ): any {
    const config = session.configuration;

    return {
      Image: session.containerImage,
      name: containerName,
      WorkingDir: config.workingDirectory,
      Env: Object.entries(config.environmentVariables).map(([key, value]) => `${key}=${value}`),
      Cmd: config.command || ['/bin/sh'],
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
      Tty: true,
      OpenStdin: true,
      StdinOnce: false,
      HostConfig: {
        Memory: config.memory * 1024 * 1024, // Convert MB to bytes
        CpuQuota: Math.floor(config.cpus * 100000),
        CpuPeriod: 100000,
        NetworkMode: config.networkAccess ? 'bridge' : 'none',
        ReadonlyRootfs: config.securityOptions.readOnlyRootFilesystem,
        SecurityOpt: this.buildSecurityOptions(config.securityOptions),
        CapDrop: config.securityOptions.dropCapabilities,
        CapAdd: config.securityOptions.addCapabilities,
        Binds: [
          `${workspacePath}:${config.workingDirectory}:rw`,
          ...config.volumes.map(v => `${v.source}:${v.target}:${v.readOnly ? 'ro' : 'rw'}`)
        ],
        Ulimits: [
          { Name: 'nofile', Soft: 1024, Hard: 1024 },
          { Name: 'nproc', Soft: 1024, Hard: 1024 }
        ],
        PidsLimit: 100,
        AutoRemove: false
      }
    };
  }

  private buildSecurityOptions(securityOptions: any): string[] {
    const options: string[] = [];

    if (securityOptions.noNewPrivileges) {
      options.push('no-new-privileges:true');
    }

    if (securityOptions.seccompProfile) {
      options.push(`seccomp:${securityOptions.seccompProfile}`);
    }

    if (securityOptions.apparmorProfile) {
      options.push(`apparmor:${securityOptions.apparmorProfile}`);
    }

    return options;
  }

  private async ensureImage(imageName: string): Promise<void> {
    try {
      await this.docker.getImage(imageName).inspect();
    } catch (error) {
      logger.info('Pulling image', { imageName });
      
      const stream = await this.docker.pull(imageName);
      await new Promise((resolve, reject) => {
        this.docker.modem.followProgress(stream, (err, res) => {
          if (err) reject(err);
          else resolve(res);
        });
      });

      logger.info('Image pulled successfully', { imageName });
    }
  }

  private validateCommand(command: string[]): void {
    const blockedCommands = config.execution.blockedCommands;
    const allowedCommands = config.execution.allowedCommands;

    if (allowedCommands.length > 0) {
      const isAllowed = allowedCommands.some(allowed => 
        command[0].includes(allowed)
      );
      if (!isAllowed) {
        throw new Error(`Command not allowed: ${command[0]}`);
      }
    }

    const isBlocked = blockedCommands.some(blocked => 
      command.some(arg => arg.includes(blocked))
    );
    if (isBlocked) {
      throw new Error(`Blocked command detected: ${command.join(' ')}`);
    }
  }

  private getWorkspacePath(workspaceId: string): string {
    return path.join(config.storage.basePath, 'workspaces', workspaceId);
  }

  private startStatsCollection(): void {
    setInterval(async () => {
      for (const [sessionId, container] of this.activeContainers) {
        try {
          const stats = await container.stats({ stream: false });
          this.updateContainerStats(sessionId, stats);
        } catch (error) {
          // Container might be stopped or removed
        }
      }
    }, config.monitoring.metricsInterval);
  }

  private startContainerStatsCollection(sessionId: string, container: Docker.Container): void {
    // Individual container stats collection is handled by the global stats collection
  }

  private updateContainerStats(sessionId: string, rawStats: any): void {
    const stats: ContainerStats = {
      cpuUsage: this.calculateCpuUsage(rawStats),
      memoryUsage: rawStats.memory_stats.usage || 0,
      memoryLimit: rawStats.memory_stats.limit || 0,
      networkIn: this.calculateNetworkIn(rawStats),
      networkOut: this.calculateNetworkOut(rawStats),
      diskRead: this.calculateDiskRead(rawStats),
      diskWrite: this.calculateDiskWrite(rawStats),
      timestamp: new Date()
    };

    this.containerStats.set(sessionId, stats);
  }

  private calculateCpuUsage(stats: any): number {
    const cpuDelta = stats.cpu_stats.cpu_usage.total_usage - 
                     (stats.precpu_stats.cpu_usage?.total_usage || 0);
    const systemDelta = stats.cpu_stats.system_cpu_usage - 
                        (stats.precpu_stats.system_cpu_usage || 0);
    
    if (systemDelta > 0 && cpuDelta > 0) {
      return (cpuDelta / systemDelta) * stats.cpu_stats.online_cpus * 100;
    }
    return 0;
  }

  private calculateNetworkIn(stats: any): number {
    if (!stats.networks) return 0;
    return Object.values(stats.networks).reduce((total: number, network: any) => 
      total + (network.rx_bytes || 0), 0);
  }

  private calculateNetworkOut(stats: any): number {
    if (!stats.networks) return 0;
    return Object.values(stats.networks).reduce((total: number, network: any) => 
      total + (network.tx_bytes || 0), 0);
  }

  private calculateDiskRead(stats: any): number {
    if (!stats.blkio_stats?.io_service_bytes_recursive) return 0;
    return stats.blkio_stats.io_service_bytes_recursive
      .filter((item: any) => item.op === 'Read')
      .reduce((total: number, item: any) => total + item.value, 0);
  }

  private calculateDiskWrite(stats: any): number {
    if (!stats.blkio_stats?.io_service_bytes_recursive) return 0;
    return stats.blkio_stats.io_service_bytes_recursive
      .filter((item: any) => item.op === 'Write')
      .reduce((total: number, item: any) => total + item.value, 0);
  }

  private startCleanupProcess(): void {
    setInterval(async () => {
      try {
        const cleanedCount = await this.cleanupExpiredContainers();
        if (cleanedCount > 0) {
          logger.info('Container cleanup completed', { cleanedCount });
        }
      } catch (error) {
        logger.error('Container cleanup failed', error);
      }
    }, config.execution.cleanupInterval);
  }
}