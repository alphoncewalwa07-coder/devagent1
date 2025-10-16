import * as fs from 'fs-extra';
import * as path from 'path';
import { config } from '../config';
import { logger } from '@devagent/shared';
import * as archiver from 'archiver';
import * as tar from 'tar-stream';
import { Readable } from 'stream';
import * as mime from 'mime-types';
import * as chokidar from 'chokidar';
import { EventEmitter } from 'events';

export interface WorkspaceInfo {
  id: string;
  path: string;
  size: number; // bytes
  fileCount: number;
  createdAt: Date;
  lastModified: Date;
  files: FileInfo[];
}

export interface FileInfo {
  name: string;
  path: string;
  size: number;
  type: 'file' | 'directory';
  mimeType?: string;
  permissions: string;
  createdAt: Date;
  modifiedAt: Date;
  isHidden: boolean;
}

export interface FileWatchEvent {
  type: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  path: string;
  stats?: fs.Stats;
}

export class WorkspaceService extends EventEmitter {
  private basePath: string;
  private watchers: Map<string, chokidar.FSWatcher> = new Map();

  constructor() {
    super();
    this.basePath = path.join(config.storage.basePath, 'workspaces');
    this.ensureBasePath();
  }

  async createWorkspace(workspaceId: string, tenantId: string): Promise<string> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      // Ensure workspace directory exists
      await fs.ensureDir(workspacePath);

      // Create basic structure
      await fs.ensureDir(path.join(workspacePath, 'src'));
      await fs.ensureDir(path.join(workspacePath, 'output'));
      await fs.ensureDir(path.join(workspacePath, 'temp'));

      // Create workspace metadata
      const metadata = {
        id: workspaceId,
        tenantId,
        createdAt: new Date().toISOString(),
        version: '1.0.0'
      };

      await fs.writeJson(path.join(workspacePath, '.workspace'), metadata, { spaces: 2 });

      // Create README
      const readme = `# Workspace ${workspaceId}

This is a DevAgent execution workspace.

## Structure
- \`src/\` - Source code files
- \`output/\` - Generated output files
- \`temp/\` - Temporary files

Created: ${new Date().toISOString()}
`;

      await fs.writeFile(path.join(workspacePath, 'README.md'), readme);

      logger.info('Workspace created', {
        workspaceId,
        tenantId,
        path: workspacePath
      });

      return workspacePath;
    } catch (error) {
      logger.error('Failed to create workspace', {
        workspaceId,
        tenantId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      // Stop watching if active
      await this.stopWatching(workspaceId);

      // Remove workspace directory
      await fs.remove(workspacePath);

      logger.info('Workspace deleted', {
        workspaceId,
        path: workspacePath
      });
    } catch (error) {
      logger.error('Failed to delete workspace', {
        workspaceId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async cleanupWorkspace(workspaceId: string): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      // Stop watching
      await this.stopWatching(workspaceId);

      // Clean up temporary files
      const tempPath = path.join(workspacePath, 'temp');
      if (await fs.pathExists(tempPath)) {
        await fs.emptyDir(tempPath);
      }

      // Remove large files (> 10MB)
      const files = await this.listFiles(workspaceId);
      for (const file of files) {
        if (file.type === 'file' && file.size > 10 * 1024 * 1024) {
          await fs.remove(path.join(workspacePath, file.path));
          logger.info('Large file removed during cleanup', {
            workspaceId,
            file: file.path,
            size: file.size
          });
        }
      }

      logger.info('Workspace cleaned up', { workspaceId });
    } catch (error) {
      logger.error('Failed to cleanup workspace', {
        workspaceId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async writeFile(workspaceId: string, filePath: string, content: string | Buffer): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const fullPath = path.join(workspacePath, filePath);

    try {
      // Validate file path
      this.validateFilePath(filePath);

      // Ensure directory exists
      await fs.ensureDir(path.dirname(fullPath));

      // Check file size limit
      const contentSize = Buffer.isBuffer(content) ? content.length : Buffer.byteLength(content);
      if (contentSize > config.storage.maxFileSize) {
        throw new Error(`File size exceeds limit: ${contentSize} > ${config.storage.maxFileSize}`);
      }

      // Write file
      await fs.writeFile(fullPath, content);

      logger.debug('File written', {
        workspaceId,
        filePath,
        size: contentSize
      });
    } catch (error) {
      logger.error('Failed to write file', {
        workspaceId,
        filePath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async readFile(workspaceId: string, filePath: string, encoding: BufferEncoding = 'utf8'): Promise<string> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const fullPath = path.join(workspacePath, filePath);

    try {
      // Validate file path
      this.validateFilePath(filePath);

      // Check if file exists
      if (!(await fs.pathExists(fullPath))) {
        throw new Error(`File not found: ${filePath}`);
      }

      // Read file
      const content = await fs.readFile(fullPath, encoding);

      logger.debug('File read', {
        workspaceId,
        filePath,
        size: content.length
      });

      return content;
    } catch (error) {
      logger.error('Failed to read file', {
        workspaceId,
        filePath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async readFileBuffer(workspaceId: string, filePath: string): Promise<Buffer> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const fullPath = path.join(workspacePath, filePath);

    try {
      // Validate file path
      this.validateFilePath(filePath);

      // Check if file exists
      if (!(await fs.pathExists(fullPath))) {
        throw new Error(`File not found: ${filePath}`);
      }

      // Read file as buffer
      const buffer = await fs.readFile(fullPath);

      logger.debug('File read as buffer', {
        workspaceId,
        filePath,
        size: buffer.length
      });

      return buffer;
    } catch (error) {
      logger.error('Failed to read file as buffer', {
        workspaceId,
        filePath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async deleteFile(workspaceId: string, filePath: string): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const fullPath = path.join(workspacePath, filePath);

    try {
      // Validate file path
      this.validateFilePath(filePath);

      // Remove file
      await fs.remove(fullPath);

      logger.debug('File deleted', {
        workspaceId,
        filePath
      });
    } catch (error) {
      logger.error('Failed to delete file', {
        workspaceId,
        filePath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async listFiles(workspaceId: string, directory: string = ''): Promise<FileInfo[]> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const targetPath = path.join(workspacePath, directory);

    try {
      if (!(await fs.pathExists(targetPath))) {
        return [];
      }

      const items = await fs.readdir(targetPath);
      const files: FileInfo[] = [];

      for (const item of items) {
        const itemPath = path.join(targetPath, item);
        const relativePath = path.relative(workspacePath, itemPath);
        const stats = await fs.stat(itemPath);

        const fileInfo: FileInfo = {
          name: item,
          path: relativePath,
          size: stats.size,
          type: stats.isDirectory() ? 'directory' : 'file',
          mimeType: stats.isFile() ? mime.lookup(item) || undefined : undefined,
          permissions: this.getPermissions(stats),
          createdAt: stats.birthtime,
          modifiedAt: stats.mtime,
          isHidden: item.startsWith('.')
        };

        files.push(fileInfo);
      }

      return files.sort((a, b) => {
        // Directories first, then files
        if (a.type !== b.type) {
          return a.type === 'directory' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
    } catch (error) {
      logger.error('Failed to list files', {
        workspaceId,
        directory,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async getWorkspaceInfo(workspaceId: string): Promise<WorkspaceInfo> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      if (!(await fs.pathExists(workspacePath))) {
        throw new Error(`Workspace not found: ${workspaceId}`);
      }

      const files = await this.listFiles(workspaceId);
      const stats = await fs.stat(workspacePath);
      
      // Calculate total size
      let totalSize = 0;
      let fileCount = 0;

      for (const file of files) {
        if (file.type === 'file') {
          totalSize += file.size;
          fileCount++;
        }
      }

      return {
        id: workspaceId,
        path: workspacePath,
        size: totalSize,
        fileCount,
        createdAt: stats.birthtime,
        lastModified: stats.mtime,
        files
      };
    } catch (error) {
      logger.error('Failed to get workspace info', {
        workspaceId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async createArchive(workspaceId: string, format: 'zip' | 'tar' = 'zip'): Promise<Buffer> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      if (format === 'zip') {
        return this.createZipArchive(workspacePath);
      } else {
        return this.createTarArchive(workspacePath);
      }
    } catch (error) {
      logger.error('Failed to create archive', {
        workspaceId,
        format,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async extractArchive(workspaceId: string, archiveBuffer: Buffer, format: 'zip' | 'tar' = 'zip'): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      if (format === 'zip') {
        await this.extractZipArchive(archiveBuffer, workspacePath);
      } else {
        await this.extractTarArchive(archiveBuffer, workspacePath);
      }

      logger.info('Archive extracted', {
        workspaceId,
        format,
        size: archiveBuffer.length
      });
    } catch (error) {
      logger.error('Failed to extract archive', {
        workspaceId,
        format,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async startWatching(workspaceId: string): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);

    try {
      // Stop existing watcher if any
      await this.stopWatching(workspaceId);

      const watcher = chokidar.watch(workspacePath, {
        ignored: /(^|[\/\\])\../, // ignore dotfiles
        persistent: true,
        ignoreInitial: true
      });

      watcher
        .on('add', (filePath) => this.emitFileEvent(workspaceId, 'add', filePath))
        .on('change', (filePath) => this.emitFileEvent(workspaceId, 'change', filePath))
        .on('unlink', (filePath) => this.emitFileEvent(workspaceId, 'unlink', filePath))
        .on('addDir', (filePath) => this.emitFileEvent(workspaceId, 'addDir', filePath))
        .on('unlinkDir', (filePath) => this.emitFileEvent(workspaceId, 'unlinkDir', filePath));

      this.watchers.set(workspaceId, watcher);

      logger.info('Started watching workspace', { workspaceId });
    } catch (error) {
      logger.error('Failed to start watching workspace', {
        workspaceId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async stopWatching(workspaceId: string): Promise<void> {
    const watcher = this.watchers.get(workspaceId);
    if (watcher) {
      await watcher.close();
      this.watchers.delete(workspaceId);
      logger.info('Stopped watching workspace', { workspaceId });
    }
  }

  async copyFile(workspaceId: string, sourcePath: string, targetPath: string): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const fullSourcePath = path.join(workspacePath, sourcePath);
    const fullTargetPath = path.join(workspacePath, targetPath);

    try {
      // Validate paths
      this.validateFilePath(sourcePath);
      this.validateFilePath(targetPath);

      // Ensure target directory exists
      await fs.ensureDir(path.dirname(fullTargetPath));

      // Copy file
      await fs.copy(fullSourcePath, fullTargetPath);

      logger.debug('File copied', {
        workspaceId,
        sourcePath,
        targetPath
      });
    } catch (error) {
      logger.error('Failed to copy file', {
        workspaceId,
        sourcePath,
        targetPath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async moveFile(workspaceId: string, sourcePath: string, targetPath: string): Promise<void> {
    const workspacePath = this.getWorkspacePath(workspaceId);
    const fullSourcePath = path.join(workspacePath, sourcePath);
    const fullTargetPath = path.join(workspacePath, targetPath);

    try {
      // Validate paths
      this.validateFilePath(sourcePath);
      this.validateFilePath(targetPath);

      // Ensure target directory exists
      await fs.ensureDir(path.dirname(fullTargetPath));

      // Move file
      await fs.move(fullSourcePath, fullTargetPath);

      logger.debug('File moved', {
        workspaceId,
        sourcePath,
        targetPath
      });
    } catch (error) {
      logger.error('Failed to move file', {
        workspaceId,
        sourcePath,
        targetPath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  private getWorkspacePath(workspaceId: string): string {
    return path.join(this.basePath, workspaceId);
  }

  private async ensureBasePath(): Promise<void> {
    try {
      await fs.ensureDir(this.basePath);
    } catch (error) {
      logger.error('Failed to ensure base path', {
        basePath: this.basePath,
        error: (error as Error).message
      });
      throw error;
    }
  }

  private validateFilePath(filePath: string): void {{
    // Prevent path traversal attacks
    const normalizedPath = path.normalize(filePath);
    if (normalizedPath.includes('..') || path.isAbsolute(normalizedPath)) {
      throw new Error(`Invalid file path: ${filePath}`);
    }

    // Check file extension
    const ext = path.extname(filePath).toLowerCase();
    if (ext && !config.storage.allowedExtensions.includes(ext)) {
      throw new Error(`File extension not allowed: ${ext}`);
    }
  }

  private getPermissions(stats: fs.Stats): string {
    const mode = stats.mode;
    let permissions = '';

    // Owner permissions
    permissions += (mode & 0o400) ? 'r' : '-';
    permissions += (mode & 0o200) ? 'w' : '-';
    permissions += (mode & 0o100) ? 'x' : '-';

    // Group permissions
    permissions += (mode & 0o040) ? 'r' : '-';
    permissions += (mode & 0o020) ? 'w' : '-';
    permissions += (mode & 0o010) ? 'x' : '-';

    // Other permissions
    permissions += (mode & 0o004) ? 'r' : '-';
    permissions += (mode & 0o002) ? 'w' : '-';
    permissions += (mode & 0o001) ? 'x' : '-';

    return permissions;
  }

  private async createZipArchive(workspacePath: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      const archive = archiver('zip', { zlib: { level: 9 } });

      archive.on('data', (chunk) => chunks.push(chunk));
      archive.on('end', () => resolve(Buffer.concat(chunks)));
      archive.on('error', reject);

      archive.directory(workspacePath, false);
      archive.finalize();
    });
  }

  private async createTarArchive(workspacePath: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      const pack = tar.pack();

      pack.on('data', (chunk) => chunks.push(chunk));
      pack.on('end', () => resolve(Buffer.concat(chunks)));
      pack.on('error', reject);

      // Add files to tar
      this.addDirectoryToTar(pack, workspacePath, '').then(() => {
        pack.finalize();
      }).catch(reject);
    });
  }

  private async addDirectoryToTar(pack: any, dirPath: string, basePath: string): Promise<void> {
    const items = await fs.readdir(dirPath);

    for (const item of items) {
      const itemPath = path.join(dirPath, item);
      const relativePath = path.join(basePath, item);
      const stats = await fs.stat(itemPath);

      if (stats.isDirectory()) {
        await this.addDirectoryToTar(pack, itemPath, relativePath);
      } else {
        const content = await fs.readFile(itemPath);
        pack.entry({ name: relativePath }, content);
      }
    }
  }

  private async extractZipArchive(archiveBuffer: Buffer, targetPath: string): Promise<void> {
    // This would require a zip extraction library like yauzl or node-stream-zip
    // For now, we'll throw an error indicating it's not implemented
    throw new Error('ZIP extraction not implemented yet');
  }

  private async extractTarArchive(archiveBuffer: Buffer, targetPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const extract = tar.extract();
      const stream = new Readable();
      stream.push(archiveBuffer);
      stream.push(null);

      extract.on('entry', async (header, stream, next) => {
        const filePath = path.join(targetPath, header.name);
        
        if (header.type === 'file') {
          await fs.ensureDir(path.dirname(filePath));
          const writeStream = fs.createWriteStream(filePath);
          stream.pipe(writeStream);
          writeStream.on('finish', next);
        } else if (header.type === 'directory') {
          await fs.ensureDir(filePath);
          stream.resume();
          next();
        } else {
          stream.resume();
          next();
        }
      });

      extract.on('finish', resolve);
      extract.on('error', reject);

      stream.pipe(extract);
    });
  }

  private emitFileEvent(workspaceId: string, type: string, filePath: string): void {
    const event: FileWatchEvent = {
      type: type as any,
      path: filePath
    };

    this.emit('fileChange', { workspaceId, event });
    
    logger.debug('File change event', {
      workspaceId,
      type,
      path: filePath
    });
  }
}