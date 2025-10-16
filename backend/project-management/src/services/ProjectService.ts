import { ProjectRepository, Project, CreateProjectData, UpdateProjectData } from '../models/Project';
import { ProjectFileRepository, ProjectFile, CreateFileData } from '../models/ProjectFile';
import { StorageService } from './StorageService';
import { TemplateService } from './TemplateService';
import { logger } from '@devagent/shared';
import { config } from '../config';

export class ProjectService {
  private projectRepository: ProjectRepository;
  private fileRepository: ProjectFileRepository;
  private storageService: StorageService;
  private templateService: TemplateService;

  constructor(
    projectRepository: ProjectRepository,
    fileRepository: ProjectFileRepository,
    storageService: StorageService,
    templateService: TemplateService
  ) {
    this.projectRepository = projectRepository;
    this.fileRepository = fileRepository;
    this.storageService = storageService;
    this.templateService = templateService;
  }

  async createProject(data: CreateProjectData): Promise<Project> {
    // Check if project name is already taken
    const nameTaken = await this.projectRepository.isNameTaken(data.name, data.tenantId);
    if (nameTaken) {
      throw new Error('Project name is already taken');
    }

    // Check tenant project limits
    const stats = await this.projectRepository.getProjectStats(data.tenantId);
    if (stats.totalProjects >= config.project.maxProjects) {
      throw new Error('Maximum number of projects reached for this tenant');
    }

    // Create project
    const project = await this.projectRepository.create(data);

    // Initialize project with template
    if (data.template && data.template !== 'blank') {
      await this.initializeProjectFromTemplate(project.id, data.template, data.ownerId);
    } else {
      // Create basic project structure
      await this.createBasicProjectStructure(project.id, data.ownerId);
    }

    // Update project metadata
    const fileCount = await this.fileRepository.getFileCount(project.id);
    const totalSize = await this.fileRepository.getProjectSize(project.id);
    
    await this.projectRepository.updateMetadata(project.id, {
      fileCount,
      totalSize,
      lastActivity: new Date()
    });

    logger.info('Project created', {
      projectId: project.id,
      name: project.name,
      tenantId: project.tenantId,
      ownerId: project.ownerId,
      template: data.template
    });

    return project;
  }

  async getProject(id: string, userId: string, tenantId: string): Promise<Project | null> {
    const project = await this.projectRepository.findById(id);
    
    if (!project) {
      return null;
    }

    // Check access permissions
    if (!this.hasProjectAccess(project, userId, tenantId)) {
      throw new Error('Access denied to this project');
    }

    return project;
  }

  async updateProject(id: string, data: UpdateProjectData, userId: string, tenantId: string): Promise<Project | null> {
    const project = await this.projectRepository.findById(id);
    
    if (!project) {
      throw new Error('Project not found');
    }

    // Check permissions
    if (!this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this project');
    }

    // Check if name is being changed and is available
    if (data.name && data.name !== project.name) {
      const nameTaken = await this.projectRepository.isNameTaken(data.name, tenantId, id);
      if (nameTaken) {
        throw new Error('Project name is already taken');
      }
    }

    const updatedProject = await this.projectRepository.update(id, data);

    if (updatedProject) {
      logger.info('Project updated', {
        projectId: id,
        updatedBy: userId,
        changes: Object.keys(data)
      });
    }

    return updatedProject;
  }

  async deleteProject(id: string, userId: string, tenantId: string): Promise<boolean> {
    const project = await this.projectRepository.findById(id);
    
    if (!project) {
      throw new Error('Project not found');
    }

    // Only owner or admin can delete
    if (project.ownerId !== userId) {
      throw new Error('Only project owner can delete the project');
    }

    // Soft delete the project
    const deleted = await this.projectRepository.delete(id);

    if (deleted) {
      // Clean up storage
      await this.storageService.deleteProjectStorage(id);

      logger.info('Project deleted', {
        projectId: id,
        name: project.name,
        deletedBy: userId
      });
    }

    return deleted;
  }

  async duplicateProject(
    id: string, 
    newName: string, 
    userId: string, 
    tenantId: string
  ): Promise<Project> {
    const originalProject = await this.projectRepository.findById(id);
    
    if (!originalProject) {
      throw new Error('Project not found');
    }

    // Check access permissions
    if (!this.hasProjectAccess(originalProject, userId, tenantId)) {
      throw new Error('Access denied to this project');
    }

    // Check if new name is available
    const nameTaken = await this.projectRepository.isNameTaken(newName, tenantId);
    if (nameTaken) {
      throw new Error('Project name is already taken');
    }

    // Create new project
    const newProjectData: CreateProjectData = {
      name: newName,
      description: `Copy of ${originalProject.name}`,
      tenantId,
      ownerId: userId,
      template: 'blank',
      visibility: originalProject.visibility,
      settings: originalProject.settings,
      metadata: {
        ...originalProject.metadata,
        version: '1.0.0',
        collaborators: [userId]
      }
    };

    const newProject = await this.projectRepository.create(newProjectData);

    // Copy all files
    const files = await this.fileRepository.findByProject(id, 1, 10000);
    
    for (const file of files.files) {
      const fileData: CreateFileData = {
        projectId: newProject.id,
        path: file.path,
        name: file.name,
        type: file.type,
        content: file.content,
        mimeType: file.mimeType,
        encoding: file.encoding,
        permissions: file.permissions,
        metadata: {
          ...file.metadata,
          version: 1,
          lastModifiedBy: userId
        }
      };

      await this.fileRepository.create(fileData, userId);
    }

    // Update project metadata
    const fileCount = await this.fileRepository.getFileCount(newProject.id);
    const totalSize = await this.fileRepository.getProjectSize(newProject.id);
    
    await this.projectRepository.updateMetadata(newProject.id, {
      fileCount,
      totalSize,
      lastActivity: new Date()
    });

    logger.info('Project duplicated', {
      originalProjectId: id,
      newProjectId: newProject.id,
      newName,
      userId
    });

    return newProject;
  }

  async archiveProject(id: string, userId: string, tenantId: string): Promise<boolean> {
    const project = await this.projectRepository.findById(id);
    
    if (!project) {
      throw new Error('Project not found');
    }

    // Check permissions
    if (!this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this project');
    }

    const updated = await this.projectRepository.update(id, { status: 'archived' });

    if (updated) {
      logger.info('Project archived', {
        projectId: id,
        archivedBy: userId
      });
    }

    return !!updated;
  }

  async restoreProject(id: string, userId: string, tenantId: string): Promise<boolean> {
    const project = await this.projectRepository.findById(id);
    
    if (!project) {
      throw new Error('Project not found');
    }

    // Check permissions
    if (!this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this project');
    }

    const updated = await this.projectRepository.update(id, { status: 'active' });

    if (updated) {
      logger.info('Project restored', {
        projectId: id,
        restoredBy: userId
      });
    }

    return !!updated;
  }

  async addCollaborator(
    projectId: string, 
    collaboratorId: string, 
    userId: string, 
    tenantId: string
  ): Promise<boolean> {
    const project = await this.projectRepository.findById(projectId);
    
    if (!project) {
      throw new Error('Project not found');
    }

    // Check permissions (owner or existing collaborator)
    if (!this.hasProjectWriteAccess(project, userId, tenantId)) {
      throw new Error('Access denied to modify this project');
    }

    const added = await this.projectRepository.addCollaborator(projectId, collaboratorId);

    if (added) {
      logger.info('Collaborator added to project', {
        projectId,
        collaboratorId,
        addedBy: userId
      });
    }

    return added;
  }

  async removeCollaborator(
    projectId: string, 
    collaboratorId: string, 
    userId: string, 
    tenantId: string
  ): Promise<boolean> {
    const project = await this.projectRepository.findById(projectId);
    
    if (!project) {
      throw new Error('Project not found');
    }

    // Check permissions (owner only)
    if (project.ownerId !== userId) {
      throw new Error('Only project owner can remove collaborators');
    }

    // Cannot remove owner
    if (collaboratorId === project.ownerId) {
      throw new Error('Cannot remove project owner');
    }

    const removed = await this.projectRepository.removeCollaborator(projectId, collaboratorId);

    if (removed) {
      logger.info('Collaborator removed from project', {
        projectId,
        collaboratorId,
        removedBy: userId
      });
    }

    return removed;
  }

  async getProjectStats(tenantId: string): Promise<any> {
    return this.projectRepository.getProjectStats(tenantId);
  }

  getProjectRepository(): ProjectRepository {
    return this.projectRepository;
  }

  private async initializeProjectFromTemplate(
    projectId: string, 
    templateName: string, 
    userId: string
  ): Promise<void> {
    const templateFiles = await this.templateService.getTemplateFiles(templateName);
    
    for (const templateFile of templateFiles) {
      const fileData: CreateFileData = {
        projectId,
        path: templateFile.path,
        name: templateFile.name,
        type: templateFile.type,
        content: templateFile.content,
        mimeType: templateFile.mimeType,
        permissions: {
          read: true,
          write: true,
          execute: templateFile.executable || false,
          owner: userId
        },
        metadata: {
          isGenerated: true,
          tags: ['template']
        }
      };

      await this.fileRepository.create(fileData, userId);
    }
  }

  private async createBasicProjectStructure(projectId: string, userId: string): Promise<void> {
    // Create basic directories
    const directories = [
      { path: 'src', name: 'src' },
      { path: 'docs', name: 'docs' },
      { path: 'tests', name: 'tests' }
    ];

    for (const dir of directories) {
      const dirData: CreateFileData = {
        projectId,
        path: dir.path,
        name: dir.name,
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

    // Create README.md
    const readmeContent = `# Project

This is a new DevAgent project.

## Getting Started

Add your project description and instructions here.
`;

    const readmeData: CreateFileData = {
      projectId,
      path: 'README.md',
      name: 'README.md',
      type: 'file',
      content: readmeContent,
      mimeType: 'text/markdown',
      permissions: {
        read: true,
        write: true,
        execute: false,
        owner: userId
      }
    };

    await this.fileRepository.create(readmeData, userId);
  }

  private hasProjectAccess(project: Project, userId: string, tenantId: string): boolean {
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
      // In a real implementation, you'd check if user is in the same team
      return true;
    }

    return false;
  }

  private hasProjectWriteAccess(project: Project, userId: string, tenantId: string): boolean {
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