import { DatabaseConnection } from '@devagent/shared';

export interface ProjectFile {
  id: string;
  projectId: string;
  path: string;
  name: string;
  type: 'file' | 'directory';
  content?: string;
  size: number;
  mimeType?: string;
  encoding?: string;
  permissions: FilePermissions;
  metadata: FileMetadata;
  createdAt: Date;
  updatedAt: Date;
}

export interface FilePermissions {
  read: boolean;
  write: boolean;
  execute: boolean;
  owner: string;
  group?: string;
}

export interface FileMetadata {
  language?: string;
  lineCount?: number;
  checksum: string;
  version: number;
  lastModifiedBy: string;
  isGenerated: boolean;
  isBinary: boolean;
  tags: string[];
}

export interface CreateFileData {
  projectId: string;
  path: string;
  name: string;
  type: 'file' | 'directory';
  content?: string;
  mimeType?: string;
  encoding?: string;
  permissions?: Partial<FilePermissions>;
  metadata?: Partial<FileMetadata>;
}

export interface UpdateFileData {
  content?: string;
  permissions?: Partial<FilePermissions>;
  metadata?: Partial<FileMetadata>;
}

export interface FileListResult {
  files: ProjectFile[];
  total: number;
}

export interface FileTreeNode {
  id: string;
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  children?: FileTreeNode[];
  metadata: FileMetadata;
}

export class ProjectFileRepository {
  private db: DatabaseConnection;

  constructor(database: DatabaseConnection) {
    this.db = database;
  }

  async create(data: CreateFileData, userId: string): Promise<ProjectFile> {
    const defaultPermissions: FilePermissions = {
      read: true,
      write: true,
      execute: data.type === 'file' && (data.name.endsWith('.sh') || data.name.endsWith('.bat')),
      owner: userId
    };

    const defaultMetadata: FileMetadata = {
      checksum: this.calculateChecksum(data.content || ''),
      version: 1,
      lastModifiedBy: userId,
      isGenerated: false,
      isBinary: this.isBinaryFile(data.mimeType),
      tags: []
    };

    const query = `
      INSERT INTO project_files (
        project_id, path, name, type, content, size, mime_type, encoding,
        permissions, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `;

    const content = data.content || '';
    const size = data.type === 'file' ? Buffer.byteLength(content, 'utf8') : 0;

    const values = [
      data.projectId,
      data.path,
      data.name,
      data.type,
      data.type === 'file' ? content : null,
      size,
      data.mimeType || this.getMimeType(data.name),
      data.encoding || 'utf8',
      JSON.stringify({ ...defaultPermissions, ...data.permissions }),
      JSON.stringify({ ...defaultMetadata, ...data.metadata })
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToFile(result.rows[0]);
  }

  async findById(id: string): Promise<ProjectFile | null> {
    const query = 'SELECT * FROM project_files WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    return result.rows.length > 0 ? this.mapRowToFile(result.rows[0]) : null;
  }

  async findByPath(projectId: string, path: string): Promise<ProjectFile | null> {
    const query = 'SELECT * FROM project_files WHERE project_id = $1 AND path = $2';
    const result = await this.db.query(query, [projectId, path]);
    
    return result.rows.length > 0 ? this.mapRowToFile(result.rows[0]) : null;
  }

  async findByProject(
    projectId: string,
    page: number = 1,
    limit: number = 100,
    filters?: {
      type?: 'file' | 'directory';
      path?: string;
      search?: string;
      mimeType?: string;
    }
  ): Promise<FileListResult> {
    const offset = (page - 1) * limit;
    let whereClause = 'WHERE project_id = $1';
    let values: any[] = [projectId];
    let paramIndex = 2;

    if (filters?.type) {
      whereClause += ` AND type = $${paramIndex}`;
      values.push(filters.type);
      paramIndex++;
    }

    if (filters?.path) {
      whereClause += ` AND path LIKE $${paramIndex}`;
      values.push(`${filters.path}%`);
      paramIndex++;
    }

    if (filters?.search) {
      whereClause += ` AND (name ILIKE $${paramIndex} OR content ILIKE $${paramIndex})`;
      values.push(`%${filters.search}%`);
      paramIndex++;
    }

    if (filters?.mimeType) {
      whereClause += ` AND mime_type = $${paramIndex}`;
      values.push(filters.mimeType);
      paramIndex++;
    }

    // Get total count
    const countQuery = `SELECT COUNT(*) FROM project_files ${whereClause}`;
    const countResult = await this.db.query(countQuery, values);
    const total = parseInt(countResult.rows[0].count);

    // Get files
    const query = `
      SELECT * FROM project_files ${whereClause}
      ORDER BY type DESC, name ASC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;
    values.push(limit, offset);

    const result = await this.db.query(query, values);
    const files = result.rows.map(row => this.mapRowToFile(row));

    return { files, total };
  }

  async getFileTree(projectId: string): Promise<FileTreeNode[]> {
    const query = `
      SELECT id, name, path, type, size, metadata
      FROM project_files 
      WHERE project_id = $1
      ORDER BY path, type DESC, name
    `;

    const result = await this.db.query(query, [projectId]);
    return this.buildFileTree(result.rows);
  }

  async update(id: string, data: UpdateFileData, userId: string): Promise<ProjectFile | null> {
    const fields: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (data.content !== undefined) {
      fields.push(`content = $${paramIndex}`);
      values.push(data.content);
      paramIndex++;

      fields.push(`size = $${paramIndex}`);
      values.push(Buffer.byteLength(data.content, 'utf8'));
      paramIndex++;

      // Update metadata with new checksum and version
      const currentFile = await this.findById(id);
      if (currentFile) {
        const newMetadata = {
          ...currentFile.metadata,
          checksum: this.calculateChecksum(data.content),
          version: currentFile.metadata.version + 1,
          lastModifiedBy: userId,
          ...data.metadata
        };

        fields.push(`metadata = $${paramIndex}`);
        values.push(JSON.stringify(newMetadata));
        paramIndex++;
      }
    }

    if (data.permissions !== undefined) {
      fields.push(`permissions = permissions || $${paramIndex}::jsonb`);
      values.push(JSON.stringify(data.permissions));
      paramIndex++;
    }

    if (data.metadata !== undefined && data.content === undefined) {
      fields.push(`metadata = metadata || $${paramIndex}::jsonb`);
      values.push(JSON.stringify(data.metadata));
      paramIndex++;
    }

    if (fields.length === 0) {
      return this.findById(id);
    }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE project_files 
      SET ${fields.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows.length > 0 ? this.mapRowToFile(result.rows[0]) : null;
  }

  async delete(id: string): Promise<boolean> {
    const query = 'DELETE FROM project_files WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async deleteByPath(projectId: string, path: string): Promise<boolean> {
    const query = 'DELETE FROM project_files WHERE project_id = $1 AND (path = $2 OR path LIKE $3)';
    const result = await this.db.query(query, [projectId, path, `${path}/%`]);
    return result.rowCount > 0;
  }

  async move(id: string, newPath: string, newName?: string): Promise<ProjectFile | null> {
    const fields = ['path = $2', 'updated_at = NOW()'];
    const values = [id, newPath];
    let paramIndex = 3;

    if (newName) {
      fields.push(`name = $${paramIndex}`);
      values.push(newName);
      paramIndex++;
    }

    const query = `
      UPDATE project_files 
      SET ${fields.join(', ')}
      WHERE id = $1
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows.length > 0 ? this.mapRowToFile(result.rows[0]) : null;
  }

  async copy(id: string, newPath: string, newName?: string, userId?: string): Promise<ProjectFile | null> {
    const originalFile = await this.findById(id);
    if (!originalFile) return null;

    const copyData: CreateFileData = {
      projectId: originalFile.projectId,
      path: newPath,
      name: newName || originalFile.name,
      type: originalFile.type,
      content: originalFile.content,
      mimeType: originalFile.mimeType,
      encoding: originalFile.encoding,
      permissions: originalFile.permissions,
      metadata: {
        ...originalFile.metadata,
        version: 1,
        lastModifiedBy: userId || originalFile.metadata.lastModifiedBy
      }
    };

    return this.create(copyData, userId || originalFile.metadata.lastModifiedBy);
  }

  async getProjectSize(projectId: string): Promise<number> {
    const query = 'SELECT COALESCE(SUM(size), 0) as total_size FROM project_files WHERE project_id = $1';
    const result = await this.db.query(query, [projectId]);
    return parseInt(result.rows[0].total_size);
  }

  async getFileCount(projectId: string): Promise<number> {
    const query = 'SELECT COUNT(*) as file_count FROM project_files WHERE project_id = $1 AND type = $2';
    const result = await this.db.query(query, [projectId, 'file']);
    return parseInt(result.rows[0].file_count);
  }

  async searchFiles(
    projectId: string,
    searchTerm: string,
    options?: {
      fileTypes?: string[];
      caseSensitive?: boolean;
      regex?: boolean;
    }
  ): Promise<ProjectFile[]> {
    let whereClause = 'WHERE project_id = $1 AND type = $2';
    let values: any[] = [projectId, 'file'];
    let paramIndex = 3;

    if (options?.regex) {
      whereClause += ` AND content ~${options.caseSensitive ? '' : '*'} $${paramIndex}`;
    } else {
      whereClause += ` AND content ${options?.caseSensitive ? 'LIKE' : 'ILIKE'} $${paramIndex}`;
      searchTerm = `%${searchTerm}%`;
    }
    values.push(searchTerm);
    paramIndex++;

    if (options?.fileTypes && options.fileTypes.length > 0) {
      whereClause += ` AND mime_type = ANY($${paramIndex})`;
      values.push(options.fileTypes);
      paramIndex++;
    }

    const query = `
      SELECT * FROM project_files ${whereClause}
      ORDER BY name
    `;

    const result = await this.db.query(query, values);
    return result.rows.map(row => this.mapRowToFile(row));
  }

  private buildFileTree(rows: any[]): FileTreeNode[] {
    const nodeMap = new Map<string, FileTreeNode>();
    const rootNodes: FileTreeNode[] = [];

    // Create all nodes
    for (const row of rows) {
      const node: FileTreeNode = {
        id: row.id,
        name: row.name,
        path: row.path,
        type: row.type,
        size: row.size,
        metadata: row.metadata,
        children: row.type === 'directory' ? [] : undefined
      };
      nodeMap.set(row.path, node);
    }

    // Build tree structure
    for (const row of rows) {
      const node = nodeMap.get(row.path)!;
      const parentPath = this.getParentPath(row.path);

      if (parentPath && nodeMap.has(parentPath)) {
        const parent = nodeMap.get(parentPath)!;
        if (parent.children) {
          parent.children.push(node);
        }
      } else {
        rootNodes.push(node);
      }
    }

    return rootNodes;
  }

  private getParentPath(path: string): string | null {
    const parts = path.split('/').filter(p => p);
    if (parts.length <= 1) return null;
    return parts.slice(0, -1).join('/');
  }

  private calculateChecksum(content: string): string {
    const crypto = require('crypto');
    return crypto.createHash('md5').update(content).digest('hex');
  }

  private isBinaryFile(mimeType?: string): boolean {
    if (!mimeType) return false;
    return !mimeType.startsWith('text/') && 
           !mimeType.includes('json') && 
           !mimeType.includes('xml') && 
           !mimeType.includes('javascript') &&
           !mimeType.includes('typescript');
  }

  private getMimeType(filename: string): string {
    const ext = filename.split('.').pop()?.toLowerCase();
    const mimeTypes: Record<string, string> = {
      'js': 'application/javascript',
      'ts': 'application/typescript',
      'jsx': 'application/javascript',
      'tsx': 'application/typescript',
      'py': 'text/x-python',
      'java': 'text/x-java-source',
      'cpp': 'text/x-c++src',
      'c': 'text/x-csrc',
      'h': 'text/x-chdr',
      'html': 'text/html',
      'css': 'text/css',
      'json': 'application/json',
      'md': 'text/markdown',
      'txt': 'text/plain',
      'yml': 'application/x-yaml',
      'yaml': 'application/x-yaml',
      'xml': 'application/xml',
      'sql': 'application/sql',
      'sh': 'application/x-sh',
      'bat': 'application/x-bat',
      'ps1': 'application/x-powershell'
    };

    return mimeTypes[ext || ''] || 'text/plain';
  }

  private mapRowToFile(row: any): ProjectFile {
    return {
      id: row.id,
      projectId: row.project_id,
      path: row.path,
      name: row.name,
      type: row.type,
      content: row.content,
      size: row.size,
      mimeType: row.mime_type,
      encoding: row.encoding,
      permissions: row.permissions,
      metadata: row.metadata,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}