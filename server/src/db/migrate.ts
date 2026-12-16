import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { loadConfig } from '../config.js'
import { createPool } from './pool.js'

async function migrate() {
  const config = loadConfig()
  const pool = createPool(config)
  const directory = path.resolve(config.MIGRATIONS_DIR)
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`)
    const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()
    for (const file of files) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query('SELECT pg_advisory_xact_lock(739201)')
        const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file])
        if (applied.rowCount === 0) {
          const sql = await readFile(path.join(directory, file), 'utf8')
          await client.query(sql)
          await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
          console.log(`Applied migration: ${file}`)
        }
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined)
        throw new Error(`Migration failed: ${file}`, { cause: error })
      } finally {
        client.release()
      }
    }
    console.log('Database migrations are up to date.')
  } finally {
    await pool.end()
  }
}

migrate().catch(() => {
  console.error('Database migration failed. Check database availability and permissions.')
  process.exitCode = 1
})
