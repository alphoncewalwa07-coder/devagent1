import { Request, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { FileService } from '../services/FileService';
import { createSuccessResponse, createErrorResponse, logger } from '@devagent/shared';
import multer from 'multer';
import { config } from '../config';

// Configure multer for file uploads
const upload = multer({
  limits: {
    fileSize: config.storage.maxFileSize,
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const ext = file.originalname.split('.').pop()?.toLowerCase();
    if (ext && config.storage.allowedExtensions.includes(`.${ext}`)) {
      cb(null, true);
    } else {
      cb(new Error('File type not allowed'));
    }
  }
});

export class FileController {
  private fileService: FileService;

  constructor(fileService: FileService) {
    this.fileService = fileService;
  }

  // Validation rules
  static createFileValidation = [
    body('projectId').isUUID().withMessage('Valid project ID is required'),
    body('path').isLength({ min: 1, max: 260 }).withMessage('File path must be 1-260 characters'),
    body('name').isLength({ min: 1, max: 255 }).withMessage('File name must be 1-255 characters'),
    body('type').isIn(['file', 'directory']).withMessage('Type must be file or directory'),
    body('content').optional().isString().withMessage('Content must be a string')
  ];

  static updateFileValidation = [
    body('content').optional().isString().withMessage('Content must be a string')
  ];

  createFile = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { projectId, path, name, type, content, mimeType, encoding } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const fileData = {
        projectId,
        path,
        name,
        type,
        content,
        mimeType,
        encoding
      };

      const file = await this.fileService.createFile(fileData, userId, tenantId);

      logger.info('File created via API', {
        fileId: file.id,
        projectId,
        path,
        type,
        userId
      });

      res.status(201).json(createSuccessResponse(file, 'File created successfully'));
    } catch (error: any) {
      logger.error('Create file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('already exists')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('size exceeds') || error.message.includes('limit exceeded')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  uploadFiles = async (req: any, res: Response): Promise<void> => {
    upload.array('files')(req, res, async (err) => {
      if (err) {
        logger.error('File upload error', err);
        res.status(400).json(createErrorResponse(err.message));
        return;
      }

      try {
        const { projectId, basePath = '' } = req.body;
        const userId = req.user.userId;
        const tenantId = req.user.tenantId;
        const files = req.files as Express.Multer.File[];

        if (!projectId) {
          res.status(400).json(createErrorResponse('Project ID is required'));
          return;
        }

        if (!files || files.length === 0) {
          res.status(400).json(createErrorResponse('No files uploaded'));
          return;
        }

        const uploadedFiles = [];

        for (const file of files) {
          const filePath = basePath ? `${basePath}/${file.originalname}` : file.originalname;
          
          const fileData = {
            projectId,
            path: filePath,
            name: file.originalname,
            type: 'file' as const,
            content: file.buffer.toString('utf8'),
            mimeType: file.mimetype
          };

          try {
            const createdFile = await this.fileService.createFile(fileData, userId, tenantId);
            uploadedFiles.push(createdFile);
          } catch (error: any) {
            logger.warn('Failed to upload file', {
              filename: file.originalname,
              error: error.message
            });
          }
        }

        res.status(201).json(createSuccessResponse({
          uploadedFiles,
          totalUploaded: uploadedFiles.length,
          totalFiles: files.length
        }, `${uploadedFiles.length} files uploaded successfully`));

      } catch (error) {
        logger.error('Upload files error', error);
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    });
  };

  getFile = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const file = await this.fileService.getFile(id, userId, tenantId);

      if (!file) {
        res.status(404).json(createErrorResponse('File not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(file));
    } catch (error: any) {
      logger.error('Get file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getFileByPath = async (req: any, res: Response): Promise<void> => {
    try {
      const { projectId } = req.params;
      const filePath = req.query.path as string;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      if (!filePath) {
        res.status(400).json(createErrorResponse('File path is required'));
        return;
      }

      const file = await this.fileService.getFileByPath(projectId, filePath, userId, tenantId);

      if (!file) {
        res.status(404).json(createErrorResponse('File not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(file));
    } catch (error: any) {
      logger.error('Get file by path error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getProjectFiles = async (req: any, res: Response): Promise<void> => {
    try {
      const { projectId } = req.params;
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 1000);
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const filters = {
        type: req.query.type as 'file' | 'directory',
        path: req.query.path as string,
        search: req.query.search as string,
        mimeType: req.query.mimeType as string
      };

      const result = await this.fileService.getProjectFiles(
        projectId,
        userId,
        tenantId,
        page,
        limit,
        filters
      );

      res.status(200).json(createSuccessResponse({
        files: result.files,
        pagination: {
          page,
          limit,
          total: result.total,
          pages: Math.ceil(result.total / limit)
        }
      }));
    } catch (error: any) {
      logger.error('Get project files error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  getFileTree = async (req: any, res: Response): Promise<void> => {
    try {
      const { projectId } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const fileTree = await this.fileService.getFileTree(projectId, userId, tenantId);

      res.status(200).json(createSuccessResponse(fileTree));
    } catch (error: any) {
      logger.error('Get file tree error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  updateFile = async (req: any, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json(createErrorResponse('Validation failed', 'Invalid input data', errors.array()));
        return;
      }

      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;
      const updateData = req.body;

      const updatedFile = await this.fileService.updateFile(id, updateData, userId, tenantId);

      if (!updatedFile) {
        res.status(404).json(createErrorResponse('File not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(updatedFile, 'File updated successfully'));
    } catch (error: any) {
      logger.error('Update file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('size exceeds')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  deleteFile = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const deleted = await this.fileService.deleteFile(id, userId, tenantId);

      if (deleted) {
        res.status(200).json(createSuccessResponse(null, 'File deleted successfully'));
      } else {
        res.status(500).json(createErrorResponse('Failed to delete file'));
      }
    } catch (error: any) {
      logger.error('Delete file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  moveFile = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { newPath, newName } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      if (!newPath) {
        res.status(400).json(createErrorResponse('New path is required'));
        return;
      }

      const movedFile = await this.fileService.moveFile(id, newPath, newName, userId, tenantId);

      if (!movedFile) {
        res.status(404).json(createErrorResponse('File not found'));
        return;
      }

      res.status(200).json(createSuccessResponse(movedFile, 'File moved successfully'));
    } catch (error: any) {
      logger.error('Move file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('already exists')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  copyFile = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { newPath, newName } = req.body;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      if (!newPath) {
        res.status(400).json(createErrorResponse('New path is required'));
        return;
      }

      const copiedFile = await this.fileService.copyFile(id, newPath, newName, userId, tenantId);

      if (!copiedFile) {
        res.status(404).json(createErrorResponse('File not found'));
        return;
      }

      res.status(201).json(createSuccessResponse(copiedFile, 'File copied successfully'));
    } catch (error: any) {
      logger.error('Copy file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else if (error.message.includes('already exists')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('Maximum number')) {
        res.status(400).json(createErrorResponse(error.message));
      } else if (error.message.includes('not found')) {
        res.status(404).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  searchFiles = async (req: any, res: Response): Promise<void> => {
    try {
      const { projectId } = req.params;
      const { q: searchTerm } = req.query;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      if (!searchTerm || typeof searchTerm !== 'string') {
        res.status(400).json(createErrorResponse('Search term is required'));
        return;
      }

      const options = {
        fileTypes: req.query.fileTypes ? (req.query.fileTypes as string).split(',') : undefined,
        caseSensitive: req.query.caseSensitive === 'true',
        regex: req.query.regex === 'true'
      };

      const files = await this.fileService.searchFiles(projectId, searchTerm, userId, tenantId, options);

      res.status(200).json(createSuccessResponse({
        files,
        searchTerm,
        options,
        totalResults: files.length
      }));
    } catch (error: any) {
      logger.error('Search files error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };

  downloadFile = async (req: any, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user.userId;
      const tenantId = req.user.tenantId;

      const file = await this.fileService.getFile(id, userId, tenantId);

      if (!file) {
        res.status(404).json(createErrorResponse('File not found'));
        return;
      }

      if (file.type === 'directory') {
        res.status(400).json(createErrorResponse('Cannot download a directory'));
        return;
      }

      res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.send(file.content || '');
    } catch (error: any) {
      logger.error('Download file error', error);
      
      if (error.message.includes('Access denied')) {
        res.status(403).json(createErrorResponse(error.message));
      } else {
        res.status(500).json(createErrorResponse('Internal server error'));
      }
    }
  };
}