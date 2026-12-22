import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

try {
  const migrationPath = new URL('../migrations/001_initial.sql', import.meta.url);
  const migration = await readFile(fileURLToPath(migrationPath), 'utf8');
  await pool.query(migration);
  console.log('Database migration applied.');
} catch (error) {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
