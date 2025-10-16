import { User as IUser, UserRole } from '@devagent/shared';

export interface UserModel extends IUser {
  password: string;
  emailVerified: boolean;
  emailVerificationToken?: string;
  passwordResetToken?: string;
  passwordResetExpires?: Date;
  loginAttempts: number;
  lockUntil?: Date;
  twoFactorSecret?: string;
  twoFactorEnabled: boolean;
  lastLogin?: Date;
  isActive: boolean;
}

export interface CreateUserData {
  email: string;
  username: string;
  password: string;
  tenantId?: string;
  role?: UserRole;
}

export interface UpdateUserData {
  username?: string;
  email?: string;
  role?: UserRole;
  isActive?: boolean;
}

export interface LoginData {
  email: string;
  password: string;
  twoFactorCode?: string;
}

export interface PasswordResetData {
  token: string;
  newPassword: string;
}

export interface ChangePasswordData {
  currentPassword: string;
  newPassword: string;
}

export interface TwoFactorSetupData {
  secret: string;
  token: string;
}

export class UserRepository {
  private db: any;

  constructor(database: any) {
    this.db = database;
  }

  async create(userData: CreateUserData): Promise<UserModel> {
    const query = `
      INSERT INTO users (
        id, email, username, password, tenant_id, role, 
        email_verified, login_attempts, two_factor_enabled, 
        is_active, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5, 
        false, 0, false, true, NOW(), NOW()
      ) RETURNING *
    `;
    
    const values = [
      userData.email,
      userData.username,
      userData.password,
      userData.tenantId,
      userData.role || UserRole.USER
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToUser(result.rows[0]);
  }

  async findById(id: string): Promise<UserModel | null> {
    const query = 'SELECT * FROM users WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToUser(result.rows[0]);
  }

  async findByEmail(email: string): Promise<UserModel | null> {
    const query = 'SELECT * FROM users WHERE email = $1';
    const result = await this.db.query(query, [email]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToUser(result.rows[0]);
  }

  async findByUsername(username: string): Promise<UserModel | null> {
    const query = 'SELECT * FROM users WHERE username = $1';
    const result = await this.db.query(query, [username]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToUser(result.rows[0]);
  }

  async findByTenant(tenantId: string, page: number = 1, limit: number = 10): Promise<{
    users: UserModel[];
    total: number;
  }> {
    const offset = (page - 1) * limit;
    
    const countQuery = 'SELECT COUNT(*) FROM users WHERE tenant_id = $1';
    const countResult = await this.db.query(countQuery, [tenantId]);
    const total = parseInt(countResult.rows[0].count);

    const query = `
      SELECT * FROM users 
      WHERE tenant_id = $1 
      ORDER BY created_at DESC 
      LIMIT $2 OFFSET $3
    `;
    const result = await this.db.query(query, [tenantId, limit, offset]);
    
    const users = result.rows.map(row => this.mapRowToUser(row));
    
    return { users, total };
  }

  async update(id: string, userData: UpdateUserData): Promise<UserModel | null> {
    const fields = [];
    const values = [];
    let paramCount = 1;

    if (userData.username !== undefined) {
      fields.push(`username = $${paramCount++}`);
      values.push(userData.username);
    }

    if (userData.email !== undefined) {
      fields.push(`email = $${paramCount++}`);
      values.push(userData.email);
    }

    if (userData.role !== undefined) {
      fields.push(`role = $${paramCount++}`);
      values.push(userData.role);
    }

    if (userData.isActive !== undefined) {
      fields.push(`is_active = $${paramCount++}`);
      values.push(userData.isActive);
    }

    if (fields.length === 0) {
      return this.findById(id);
    }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE users 
      SET ${fields.join(', ')} 
      WHERE id = $${paramCount} 
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToUser(result.rows[0]);
  }

  async updatePassword(id: string, hashedPassword: string): Promise<boolean> {
    const query = `
      UPDATE users 
      SET password = $1, password_reset_token = NULL, password_reset_expires = NULL, updated_at = NOW()
      WHERE id = $2
    `;
    
    const result = await this.db.query(query, [hashedPassword, id]);
    return result.rowCount > 0;
  }

  async setEmailVerificationToken(id: string, token: string): Promise<boolean> {
    const query = `
      UPDATE users 
      SET email_verification_token = $1, updated_at = NOW()
      WHERE id = $2
    `;
    
    const result = await this.db.query(query, [token, id]);
    return result.rowCount > 0;
  }

  async verifyEmail(token: string): Promise<boolean> {
    const query = `
      UPDATE users 
      SET email_verified = true, email_verification_token = NULL, updated_at = NOW()
      WHERE email_verification_token = $1
    `;
    
    const result = await this.db.query(query, [token]);
    return result.rowCount > 0;
  }

  async setPasswordResetToken(id: string, token: string, expires: Date): Promise<boolean> {
    const query = `
      UPDATE users 
      SET password_reset_token = $1, password_reset_expires = $2, updated_at = NOW()
      WHERE id = $3
    `;
    
    const result = await this.db.query(query, [token, expires, id]);
    return result.rowCount > 0;
  }

  async findByPasswordResetToken(token: string): Promise<UserModel | null> {
    const query = `
      SELECT * FROM users 
      WHERE password_reset_token = $1 AND password_reset_expires > NOW()
    `;
    const result = await this.db.query(query, [token]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToUser(result.rows[0]);
  }

  async incrementLoginAttempts(id: string): Promise<void> {
    const query = `
      UPDATE users 
      SET login_attempts = login_attempts + 1, updated_at = NOW()
      WHERE id = $1
    `;
    
    await this.db.query(query, [id]);
  }

  async lockAccount(id: string, lockUntil: Date): Promise<void> {
    const query = `
      UPDATE users 
      SET lock_until = $1, updated_at = NOW()
      WHERE id = $2
    `;
    
    await this.db.query(query, [lockUntil, id]);
  }

  async resetLoginAttempts(id: string): Promise<void> {
    const query = `
      UPDATE users 
      SET login_attempts = 0, lock_until = NULL, last_login = NOW(), updated_at = NOW()
      WHERE id = $1
    `;
    
    await this.db.query(query, [id]);
  }

  async setupTwoFactor(id: string, secret: string): Promise<boolean> {
    const query = `
      UPDATE users 
      SET two_factor_secret = $1, two_factor_enabled = true, updated_at = NOW()
      WHERE id = $2
    `;
    
    const result = await this.db.query(query, [secret, id]);
    return result.rowCount > 0;
  }

  async disableTwoFactor(id: string): Promise<boolean> {
    const query = `
      UPDATE users 
      SET two_factor_secret = NULL, two_factor_enabled = false, updated_at = NOW()
      WHERE id = $1
    `;
    
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async delete(id: string): Promise<boolean> {
    const query = 'DELETE FROM users WHERE id = $1';
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  async isEmailTaken(email: string, excludeId?: string): Promise<boolean> {
    let query = 'SELECT id FROM users WHERE email = $1';
    const values = [email];
    
    if (excludeId) {
      query += ' AND id != $2';
      values.push(excludeId);
    }
    
    const result = await this.db.query(query, values);
    return result.rows.length > 0;
  }

  async isUsernameTaken(username: string, excludeId?: string): Promise<boolean> {
    let query = 'SELECT id FROM users WHERE username = $1';
    const values = [username];
    
    if (excludeId) {
      query += ' AND id != $2';
      values.push(excludeId);
    }
    
    const result = await this.db.query(query, values);
    return result.rows.length > 0;
  }

  private mapRowToUser(row: any): UserModel {
    return {
      id: row.id,
      email: row.email,
      username: row.username,
      password: row.password,
      tenantId: row.tenant_id,
      role: row.role,
      emailVerified: row.email_verified,
      emailVerificationToken: row.email_verification_token,
      passwordResetToken: row.password_reset_token,
      passwordResetExpires: row.password_reset_expires,
      loginAttempts: row.login_attempts,
      lockUntil: row.lock_until,
      twoFactorSecret: row.two_factor_secret,
      twoFactorEnabled: row.two_factor_enabled,
      lastLogin: row.last_login,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}