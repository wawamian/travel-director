import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg'
import type { AppConfig } from '../config.js'

export function createPool(config: AppConfig) {
  return new Pool({
    connectionString: config.DATABASE_URL,
    max: config.DB_POOL_MAX,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    ...(config.DATABASE_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
  })
}

export type DbClient = Pool | PoolClient

export async function query<T extends QueryResultRow = QueryResultRow>(
  client: DbClient,
  text: string,
  values: unknown[] = [],
): Promise<QueryResult<T>> {
  return client.query<T>(text, values)
}

export async function withTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
