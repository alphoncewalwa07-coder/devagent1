import { DatabaseConnection } from '@devagent/shared';
import { config } from '../../config';
import * as fs from 'fs';
import * as path from 'path';

async function runMigrations() {
  const db = new DatabaseConnection(config.database);
  
  try {
    await db.connect();
    console.log('Connected to database');

    // Create migrations table if it doesn't exist
    await db.query(`
      CREATE TABLE IF NOT EXISTS migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Get list of migration files
    const migrationsDir = __dirname;
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql'))
      .sort();

    console.log(`Found ${migrationFiles.length} migration files`);

    // Check which migrations have already been run
    const executedMigrations = await db.query(
      'SELECT filename FROM migrations ORDER BY id'
    );
    const executedFilenames = new Set(
      executedMigrations.rows.map(row => row.filename)
    );

    // Run pending migrations
    for (const filename of migrationFiles) {
      if (executedFilenames.has(filename)) {
        console.log(`Skipping already executed migration: ${filename}`);
        continue;
      }

      console.log(`Running migration: ${filename}`);
      
      const migrationPath = path.join(migrationsDir, filename);
      const migrationSQL = fs.readFileSync(migrationPath, 'utf8');

      try {
        // Execute migration in a transaction
        await db.query('BEGIN');
        await db.query(migrationSQL);
        await db.query(
          'INSERT INTO migrations (filename) VALUES ($1)',
          [filename]
        );
        await db.query('COMMIT');
        
        console.log(`Successfully executed migration: ${filename}`);
      } catch (error) {
        await db.query('ROLLBACK');
        console.error(`Failed to execute migration ${filename}:`, error);
        throw error;
      }
    }

    console.log('All migrations completed successfully');
  } catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
  } finally {
    await db.disconnect();
  }
}

// Run migrations if this file is executed directly
if (require.main === module) {
  runMigrations().catch(console.error);
}

export { runMigrations };