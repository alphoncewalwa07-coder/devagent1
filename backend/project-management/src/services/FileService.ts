import { ProjectFileRepository, ProjectFile, CreateFileData, UpdateFileData, FileTreeNode } from '../models/ProjectFile';
import { ProjectRepository } from '../models/Project';
import { StorageService } from './StorageService';
import { logger } from '@devagent/shared';
import { config } from '../config';
import path from 'path';

export class FileService {
  private fileRepository: ProjectFileRepository;
  private projectRepository: ProjectRepository;
  private storageService: StorageService;

  constructor(
    fileRepository: ProjectFileRepository,
    projectRepository: ProjectRepository,
    storageService: StorageService
  ) {
    this.fileRepository = fileRepository;
    this.projectRepository = projectRepository;
    this.storageService = storageService;
  }

  async createFile(data: CreateFileData, userId: string, tenantId: string): Promise<ProjectFile> {
    // Verify project access
    const project = await this.projectRepository.findById(data.projectId);
    if (!project) {
      throw new Error('Project not found');
    }

    if (!this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this project');
    }

    // Check if file already exists
    const existingFile = await this.fileRepository.findByPath(data.projectId, data.path);
    if (existingFile) {
      throw new Error('File already exists at this path');
    }

    // Validate file path
    this.validateFilePath(data.path);

    // Check file size limits
    if (data.content && Buffer.byteLength(data.content, 'utf8') > config.storage.maxFileSize) {
      throw new Error('File size exceeds maximum allowed size');
    }

    // Check project limits
    const fileCount = await this.fileRepository.getFileCount(data.projectId);
    if (fileCount >= config.project.maxFilesPerProject) {
      throw new Error('Maximum number of files reached for this project');
    }

    const projectSize = await this.fileRepository.getProjectSize(data.projectId);
    if (projectSize >= config.project.maxProjectSize) {
      throw new Error('Project size limit exceeded');
    }

    // Create parent directories if they don't exist
    if (data.type === 'file') {
      await this.ensureParentDirectories(data.projectId, data.path, userId);
    }

    // Create file
    const file = await this.fileRepository.create(data, userId);

    // Store file content in storage service if it's a large file
    if (data.content && Buffer.byteLength(data.content, 'utf8') > 1024 * 1024) { // 1MB
      await this.storageService.storeFile(data.projectId, file.id, data.content);
    }

    // Update project metadata
    await this.updateProjectMetadata(data.projectId);

    logger.info('File created', {
      fileId: file.id,
      projectId: data.projectId,
      path: data.path,
      type: data.type,
      userId
    });

    return file;
  }

  async getFile(id: string, userId: string, tenantId: string): Promise<ProjectFile | null> {
    const file = await this.fileRepository.findById(id);
    
    if (!file) {
      return null;
    }

    // Verify project access
    const project = await this.projectRepository.findById(file.projectId);
    if (!project || !this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this file');
    }

    // Load content from storage if needed
    if (!file.content && file.type === 'file') {
      const content = await this.storageService.getFile(file.projectId, file.id);
      if (content) {
        file.content = content;
      }
    }

    return file;
  }

  async getFileByPath(projectId: string, filePath: string, userId: string, tenantId: string): Promise<ProjectFile | null> {
    // Verify project access
    const project = await this.projectRepository.findById(projectId);
    if (!project || !this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this project');
    }

    const file = await this.fileRepository.findByPath(projectId, filePath);
    
    if (!file) {
      return null;
    }

    // Load content from storage if needed
    if (!file.content && file.type === 'file') {
      const content = await this.storageService.getFile(projectId, file.id);
      if (content) {
        file.content = content;
      }
    }

    return file;
  }

  async updateFile(id: string, data: UpdateFileData, userId: string, tenantId: string): Promise<ProjectFile | null> {
    const file = await this.fileRepository.findById(id);
    
    if (!file) {
      throw new Error('File not found');
    }

    // Verify project access
    const project = await this.projectRepository.findById(file.projectId);
    if (!project || !this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this file');
    }

    // Check file size limits if content is being updated
    if (data.content && Buffer.byteLength(data.content, 'utf8') > config.storage.maxFileSize) {
      throw new Error('File size exceeds maximum allowed size');
    }

    // Update file
    const updatedFile = await this.fileRepository.update(id, data, userId);

    if (updatedFile && data.content) {
      // Store large files in storage service
      if (Buffer.byteLength(data.content, 'utf8') > 1024 * 1024) { // 1MB
        await this.storageService.storeFile(file.projectId, file.id, data.content);
      }

      // Update project metadata
      await this.updateProjectMetadata(file.projectId);
    }

    if (updatedFile) {
      logger.info('File updated', {
        fileId: id,
        projectId: file.projectId,
        path: file.path,
        userId,
        hasContent: !!data.content
      });
    }

    return updatedFile;
  }

  async deleteFile(id: string, userId: string, tenantId: string): Promise<boolean> {
    const file = await this.fileRepository.findById(id);
    
    if (!file) {
      throw new Error('File not found');
    }

    // Verify project access
    const project = await this.projectRepository.findById(file.projectId);
    if (!project || !this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this file');
    }

    // Delete file and its children (if directory)
    const deleted = await this.fileRepository.delete(id);

    if (deleted) {
      // Clean up storage
      await this.storageService.deleteFile(file.projectId, file.id);

      // If it's a directory, delete all files in it
      if (file.type === 'directory') {
        await this.fileRepository.deleteByPath(file.projectId, file.path);
      }

      // Update project metadata
      await this.updateProjectMetadata(file.projectId);

      logger.info('File deleted', {
        fileId: id,
        projectId: file.projectId,
        path: file.path,
        type: file.type,
        userId
      });
    }

    return deleted;
  }

  async moveFile(
    id: string, 
    newPath: string, 
    newName: string | undefined, 
    userId: string, 
    tenantId: string
  ): Promise<ProjectFile | null> {
    const file = await this.fileRepository.findById(id);
    
    if (!file) {
      throw new Error('File not found');
    }

    // Verify project access
    const project = await this.projectRepository.findById(file.projectId);
    if (!project || !this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this file');
    }

    // Validate new path
    this.validateFilePath(newPath);

    // Check if destination already exists
    const existingFile = await this.fileRepository.findByPath(file.projectId, newPath);
    if (existingFile && existingFile.id !== id) {
      throw new Error('File already exists at destination path');
    }

    // Ensure parent directories exist
    if (file.type === 'file') {
      await this.ensureParentDirectories(file.projectId, newPath, userId);
    }

    // Move file
    const movedFile = await this.fileRepository.move(id, newPath, newName);

    if (movedFile) {
      logger.info('File moved', {
        fileId: id,
        projectId: file.projectId,
        oldPath: file.path,
        newPath,
        newName,
        userId
      });
    }

    return movedFile;
  }

  async copyFile(
    id: string, 
    newPath: string, 
    newName: string | undefined, 
    userId: string, 
    tenantId: string
  ): Promise<ProjectFile | null> {
    const file = await this.fileRepository.findById(id);
    
    if (!file) {
      throw new Error('File not found');
    }

    // Verify project access
    const project = await this.projectRepository.findById(file.projectId);
    if (!project || !this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this file');
    }

    // Validate new path
    this.validateFilePath(newPath);

    // Check if destination already exists
    const existingFile = await this.fileRepository.findByPath(file.projectId, newPath);
    if (existingFile) {
      throw new Error('File already exists at destination path');
    }

    // Check project limits
    const fileCount = await this.fileRepository.getFileCount(file.projectId);
    if (fileCount >= config.project.maxFilesPerProject) {
      throw new Error('Maximum number of files reached for this project');
    }

    // Ensure parent directories exist
    if (file.type === 'file') {
      await this.ensureParentDirectories(file.projectId, newPath, userId);
    }

    // Copy file
    const copiedFile = await this.fileRepository.copy(id, newPath, newName, userId);

    if (copiedFile) {
      // Update project metadata
      await this.updateProjectMetadata(file.projectId);

      logger.info('File copied', {
        originalFileId: id,
        newFileId: copiedFile.id,
        projectId: file.projectId,
        originalPath: file.path,
        newPath,
        newName,
        userId
      });
    }

    return copiedFile;
  }

  async getFileTree(projectId: string, userId: string, tenantId: string): Promise<FileTreeNode[]> {
    // Verify project access
    const project = await this.projectRepository.findById(projectId);
    if (!project || !this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this project');
    }

    return this.fileRepository.getFileTree(projectId);
  }

  async searchFiles(
    projectId: string,
    searchTerm: string,
    userId: string,
    tenantId: string,
    options?: {
      fileTypes?: string[];
      caseSensitive?: boolean;
      regex?: boolean;
    }
  ): Promise<ProjectFile[]> {
    // Verify project access
    const project = await this.projectRepository.findById(projectId);
    if (!project || !this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this project');
    }

    return this.fileRepository.searchFiles(projectId, searchTerm, options);
  }

  async getProjectFiles(
    projectId: string,
    userId: string,
    tenantId: string,
    page: number = 1,
    limit: number = 100,
    filters?: {
      type?: 'file' | 'directory';
      path?: string;
      search?: string;
      mimeType?: string;
    }
  ): Promise<{ files: ProjectFile[]; total: number }> {
    // Verify project access
    const project = await this.projectRepository.findById(projectId);
    if (!project || !this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this project');
    }

    return this.fileRepository.findByProject(projectId, page, limit, filters);
  }

  private async ensureParentDirectories(projectId: string, filePath: string, userId: string): Promise<void> {
    const pathParts = filePath.split('/').filter(p => p);
    let currentPath = '';

    for (let i = 0; i < pathParts.length - 1; i++) {
      currentPath += (currentPath ? '/' : '') + pathParts[i];
      
      const existingDir = await this.fileRepository.findByPath(projectId, currentPath);
      if (!existingDir) {
        const dirData: CreateFileData = {
          projectId,
          path: currentPath,
          name: pathParts[i],
          type: 'directory',
          permissions: {
            read: true,
            write: true,
            execute: true,
            owner: userId
          }
        };

        await this.fileRepository.create(dirData, userId);
      }
    }
  }

  private async updateProjectMetadata(projectId: string): Promise<void> {
    const fileCount = await this.fileRepository.getFileCount(projectId);
    const totalSize = await this.fileRepository.getProjectSize(projectId);
    
    await this.projectRepository.updateMetadata(projectId, {
      fileCount,
      totalSize,
      lastActivity: new Date()
    });
  }

  private validateFilePath(filePath: string): void {
    // Check for invalid characters
    if (/[<>:"|?*]/.test(filePath)) {
      throw new Error('File path contains invalid characters');
    }

    // Check for path traversal attempts
    if (filePath.includes('..') || filePath.includes('//')) {
      throw new Error('Invalid file path');
    }

    // Check path length
    if (filePath.length > 260) {
      throw new Error('File path is too long');
    }

    // Check for reserved names
    const reservedNames = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9', 'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'];
    const fileName = path.basename(filePath).toUpperCase();
    if (reservedNames.includes(fileName)) {
      throw new Error('File name is reserved');
    }
  }

  private hasProjectAccess(project: any, userId: string, tenantId: string): boolean {
    // Check tenant access
    if (project.tenantId !== tenantId) {
      return false;
    }

    // Owner always has access
    if (project.ownerId === userId) {
      return true;
    }

    // Check if user is a collaborator
    if (project.metadata.collaborators.includes(userId)) {
      return true;
    }

    // Check visibility
    if (project.visibility === 'public') {
      return true;
    }

    if (project.visibility === 'team') {
      return true;
    }

    return false;
  }

  private hasProjectWriteAccess(project: any, userId: string, tenantId: string): boolean {
    // Check tenant access
    if (project.tenantId !== tenantId) {
      return false;
    }

    // Owner always has write access
    if (project.ownerId === userId) {
      return true;
    }

    // Check if user is a collaborator
    if (project.metadata.collaborators.includes(userId)) {
      return true;
    }

    return false;
  }
}