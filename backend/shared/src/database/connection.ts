import { Pool, PoolClient } from 'pg';
import { DatabaseConfig } from '../types';
import { logger } from '../logger';

export class DatabaseConnection {
  private pool: Pool;
  private config: DatabaseConfig;

  constructor(config: DatabaseConfig) {
    this.config = config;
    this.pool = new Pool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.username,
      password: config.password,
      ssl: config.ssl ? { rejectUnauthorized: false } : false,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    this.pool.on('error', (err) => {
      logger.error('Unexpected error on idle client', err);
    });
  }

  async getClient(): Promise<PoolClient> {
    return this.pool.connect();
  }

  async query(text: string, params?: any[]): Promise<any> {
    const client = await this.getClient();
    try {
      const result = await client.query(text, params);
      return result;
    } finally {
      client.release();
    }
  }

  async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.getClient();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.query('SELECT 1');
      return true;
    } catch (error) {
      logger.error('Database health check failed', error);
      return false;
    }
  }
}

export class MultiTenantDatabase extends DatabaseConnection {
  async queryWithTenant(tenantId: string, text: string, params?: any[]): Promise<any> {
    // Add tenant isolation to queries
    const tenantAwareQuery = this.addTenantFilter(text, tenantId);
    return this.query(tenantAwareQuery, params);
  }

  private addTenantFilter(query: string, tenantId: string): string {
    // Simple tenant isolation - in production, use more sophisticated approach
    if (query.toLowerCase().includes('where')) {
      return query.replace(/where/i, `WHERE tenant_id = '${tenantId}' AND`);
    } else if (query.toLowerCase().includes('from')) {
      return query.replace(/from\s+(\w+)/i, `FROM $1 WHERE tenant_id = '${tenantId}'`);
    }
    return query;
  }

  async createTenantSchema(tenantId: string): Promise<void> {
    const schemaName = `tenant_${tenantId.replace(/-/g, '_')}`;
    await this.query(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
  }

  async dropTenantSchema(tenantId: string): Promise<void> {
    const schemaName = `tenant_${tenantId.replace(/-/g, '_')}`;
    await this.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
  }
}