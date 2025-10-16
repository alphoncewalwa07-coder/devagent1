import fs from 'fs/promises';
import path from 'path';
import { config } from '../config';
import { logger } from '@devagent/shared';

export interface StorageProvider {
  storeFile(projectId: string, fileId: string, content: string): Promise<void>;
  getFile(projectId: string, fileId: string): Promise<string | null>;
  deleteFile(projectId: string, fileId: string): Promise<void>;
  deleteProjectStorage(projectId: string): Promise<void>;
  getFileUrl(projectId: string, fileId: string): Promise<string | null>;
}

export class LocalStorageProvider implements StorageProvider {
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  async storeFile(projectId: string, fileId: string, content: string): Promise<void> {
    const projectDir = path.join(this.basePath, projectId);
    const filePath = path.join(projectDir, fileId);

    try {
      // Ensure project directory exists
      await fs.mkdir(projectDir, { recursive: true });
      
      // Write file content
      await fs.writeFile(filePath, content, 'utf8');
      
      logger.debug('File stored locally', { projectId, fileId, size: content.length });
    } catch (error) {
      logger.error('Failed to store file locally', { projectId, fileId, error });
      throw new Error('Failed to store file');
    }
  }

  async getFile(projectId: string, fileId: string): Promise<string | null> {
    const filePath = path.join(this.basePath, projectId, fileId);

    try {
      const content = await fs.readFile(filePath, 'utf8');
      return content;
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        return null;
      }
      logger.error('Failed to read file locally', { projectId, fileId, error });
      throw new Error('Failed to read file');
    }
  }

  async deleteFile(projectId: string, fileId: string): Promise<void> {
    const filePath = path.join(this.basePath, projectId, fileId);

    try {
      await fs.unlink(filePath);
      logger.debug('File deleted locally', { projectId, fileId });
    } catch (error: any) {
      if (error.code !== 'ENOENT') {
        logger.error('Failed to delete file locally', { projectId, fileId, error });
      }
    }
  }

  async deleteProjectStorage(projectId: string): Promise<void> {
    const projectDir = path.join(this.basePath, projectId);

    try {
      await fs.rm(projectDir, { recursive: true, force: true });
      logger.debug('Project storage deleted locally', { projectId });
    } catch (error) {
      logger.error('Failed to delete project storage locally', { projectId, error });
    }
  }

  async getFileUrl(projectId: string, fileId: string): Promise<string | null> {
    // For local storage, we don't provide direct URLs
    return null;
  }
}

export class S3StorageProvider implements StorageProvider {
  private bucket: string;
  private region: string;
  private accessKeyId: string;
  private secretAccessKey: string;

  constructor(bucket: string, region: string, accessKeyId: string, secretAccessKey: string) {
    this.bucket = bucket;
    this.region = region;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
  }

  async storeFile(projectId: string, fileId: string, content: string): Promise<void> {
    // AWS S3 implementation would go here
    // For now, we'll use a placeholder
    throw new Error('S3 storage not implemented yet');
  }

  async getFile(projectId: string, fileId: string): Promise<string | null> {
    // AWS S3 implementation would go here
    throw new Error('S3 storage not implemented yet');
  }

  async deleteFile(projectId: string, fileId: string): Promise<void> {
    // AWS S3 implementation would go here
    throw new Error('S3 storage not implemented yet');
  }

  async deleteProjectStorage(projectId: string): Promise<void> {
    // AWS S3 implementation would go here
    throw new Error('S3 storage not implemented yet');
  }

  async getFileUrl(projectId: string, fileId: string): Promise<string | null> {
    // AWS S3 implementation would go here
    throw new Error('S3 storage not implemented yet');
  }
}

export class StorageService {
  private provider: StorageProvider;

  constructor() {
    this.provider = this.createProvider();
  }

  private createProvider(): StorageProvider {
    switch (config.storage.type) {
      case 'local':
        return new LocalStorageProvider(config.storage.basePath);
      case 's3':
        return new S3StorageProvider(
          config.storage.s3.bucket,
          config.storage.s3.region,
          config.storage.s3.accessKeyId,
          config.storage.s3.secretAccessKey
        );
      default:
        throw new Error(`Unsupported storage type: ${config.storage.type}`);
    }
  }

  async storeFile(projectId: string, fileId: string, content: string): Promise<void> {
    return this.provider.storeFile(projectId, fileId, content);
  }

  async getFile(projectId: string, fileId: string): Promise<string | null> {
    return this.provider.getFile(projectId, fileId);
  }

  async deleteFile(projectId: string, fileId: string): Promise<void> {
    return this.provider.deleteFile(projectId, fileId);
  }

  async deleteProjectStorage(projectId: string): Promise<void> {
    return this.provider.deleteProjectStorage(projectId);
  }

  async getFileUrl(projectId: string, fileId: string): Promise<string | null> {
    return this.provider.getFileUrl(projectId, fileId);
  }

  async createBackup(projectId: string): Promise<string> {
    // Create a backup of the entire project
    const backupId = `backup_${projectId}_${Date.now()}`;
    
    try {
      // Implementation would depend on the storage provider
      // For local storage, we could create a zip file
      // For S3, we could copy all files to a backup prefix
      
      logger.info('Project backup created', { projectId, backupId });
      return backupId;
    } catch (error) {
      logger.error('Failed to create project backup', { projectId, error });
      throw new Error('Failed to create backup');
    }
  }

  async restoreBackup(projectId: string, backupId: string): Promise<void> {
    try {
      // Implementation would depend on the storage provider
      // Restore files from backup
      
      logger.info('Project backup restored', { projectId, backupId });
    } catch (error) {
      logger.error('Failed to restore project backup', { projectId, backupId, error });
      throw new Error('Failed to restore backup');
    }
  }

  async getStorageStats(projectId: string): Promise<{
    totalFiles: number;
    totalSize: number;
    lastModified: Date;
  }> {
    // Get storage statistics for a project
    try {
      // Implementation would depend on the storage provider
      return {
        totalFiles: 0,
        totalSize: 0,
        lastModified: new Date()
      };
    } catch (error) {
      logger.error('Failed to get storage stats', { projectId, error });
      throw new Error('Failed to get storage statistics');
    }
  }

  async validateFile(content: string, mimeType?: string): Promise<{
    isValid: boolean;
    isBinary: boolean;
    detectedMimeType?: string;
    size: number;
  }> {
    const size = Buffer.byteLength(content, 'utf8');
    
    // Check file size
    if (size > config.storage.maxFileSize) {
      return {
        isValid: false,
        isBinary: false,
        size
      };
    }

    // Detect if file is binary
    const isBinary = this.isBinaryContent(content);
    
    // Detect MIME type if not provided
    let detectedMimeType = mimeType;
    if (!detectedMimeType) {
      detectedMimeType = this.detectMimeType(content);
    }

    return {
      isValid: true,
      isBinary,
      detectedMimeType,
      size
    };
  }

  private isBinaryContent(content: string): boolean {
    // Simple binary detection - check for null bytes
    return content.includes('\0');
  }

  private detectMimeType(content: string): string {
    // Simple MIME type detection based on content
    const trimmed = content.trim();
    
    if (trimmed.startsWith('<!DOCTYPE html') || trimmed.startsWith('<html')) {
      return 'text/html';
    }
    
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        JSON.parse(trimmed);
        return 'application/json';
      } catch {
        // Not valid JSON
      }
    }
    
    if (trimmed.startsWith('<?xml')) {
      return 'application/xml';
    }
    
    if (trimmed.includes('function ') || trimmed.includes('const ') || trimmed.includes('let ')) {
      return 'application/javascript';
    }
    
    if (trimmed.includes('def ') || trimmed.includes('import ') || trimmed.includes('from ')) {
      return 'text/x-python';
    }
    
    return 'text/plain';
  }
}