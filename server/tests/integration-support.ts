import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FastifyInstance } from 'fastify'
import { Pool } from 'pg'
import { buildApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { createInviteCode, hashInviteCode, hashPassword } from '../src/lib/crypto.js'
import type { StaticMapProvider } from '../src/providers/amap-static.js'
import { TestMailer } from './mailer-support.js'

const rawTestDatabaseUrl = process.env.TEST_DATABASE_URL?.trim()
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export interface PostgresContext {
  pool: Pool
  schema: string
  cleanup: () => Promise<void>
}

export const postgresTestOptions = rawTestDatabaseUrl
  ? {}
  : { skip: 'TEST_DATABASE_URL is not set; skipping real PostgreSQL integration tests without opening a connection' }

function validateTestDatabaseUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid PostgreSQL URL')
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('TEST_DATABASE_URL must use the postgresql:// or postgres:// protocol')
  }
  if (url.searchParams.has('host')) {
    throw new Error('TEST_DATABASE_URL must not override the host through a query parameter')
  }

  const hostname = url.hostname.toLowerCase()
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1'
  if (!isLocal && process.env.TEST_DATABASE_ALLOW_REMOTE !== 'true') {
    throw new Error('Refusing a remote test database host; set TEST_DATABASE_ALLOW_REMOTE=true only for a disposable remote test database')
  }

  const segments = url.pathname.split('/').filter(Boolean)
  if (segments.length !== 1 || !segments[0]) {
    throw new Error('TEST_DATABASE_URL must name exactly one database')
  }
  let databaseName: string
  try {
    databaseName = decodeURIComponent(segments[0])
  } catch {
    throw new Error('TEST_DATABASE_URL contains an invalid database name')
  }
  const normalizedName = databaseName.toLowerCase()
  if (!normalizedName.includes('travel_director_test') && !normalizedName.includes('_test')) {
    throw new Error('The test database name must contain travel_director_test or _test')
  }
  return url.toString()
}

const validatedTestDatabaseUrl = rawTestDatabaseUrl ? validateTestDatabaseUrl(rawTestDatabaseUrl) : null

function connectionForSchema(schema: string) {
  if (!validatedTestDatabaseUrl) throw new Error('TEST_DATABASE_URL is required for PostgreSQL integration tests')
  const url = new URL(validatedTestDatabaseUrl)
  url.searchParams.set('options', `-csearch_path=${schema},pg_catalog`)
  return url.toString()
}

function runCompiledMigrations(schema: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(SERVER_ROOT, 'dist/src/db/migrate.js')], {
      cwd: SERVER_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_URL: connectionForSchema(schema),
        DATABASE_SSL: process.env.TEST_DATABASE_SSL ?? 'false',
        MIGRATIONS_DIR: path.join(SERVER_ROOT, 'migrations'),
        MAIL_PROVIDER: 'file',
        PUBLIC_APP_URL: 'http://localhost:4173',
      },
      stdio: 'ignore',
      shell: false,
      windowsHide: true,
    })
    child.once('error', () => reject(new Error('Unable to start the compiled migration process')))
    child.once('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Compiled migrations failed with exit code ${code ?? 'unknown'}`))
    })
  })
}

export async function createPostgresContext(): Promise<PostgresContext> {
  if (!validatedTestDatabaseUrl) throw new Error('TEST_DATABASE_URL is required for PostgreSQL integration tests')
  const schema = `td_it_${randomUUID().replaceAll('-', '')}`
  const adminPool = new Pool({
    connectionString: validatedTestDatabaseUrl,
    max: 1,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 1_000,
  })
  let appPool: Pool | undefined
  let cleaned = false

  const cleanup = async () => {
    if (cleaned) return
    cleaned = true
    if (appPool) await appPool.end().catch(() => undefined)
    try {
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    } finally {
      await adminPool.end()
    }
  }

  try {
    await adminPool.query(`CREATE SCHEMA "${schema}"`)
    await runCompiledMigrations(schema)
    appPool = new Pool({
      connectionString: connectionForSchema(schema),
      max: 12,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 1_000,
    })
    return { pool: appPool, schema, cleanup }
  } catch {
    await cleanup().catch(() => undefined)
    throw new Error('PostgreSQL integration setup failed; verify the disposable database, permissions, and compiled migrations')
  }
}

export async function withTestApp<T>(
  context: PostgresContext,
  work: (app: FastifyInstance) => Promise<T>,
  mailer = new TestMailer(),
  environment: NodeJS.ProcessEnv = {},
  staticMapProvider?: StaticMapProvider,
) {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: connectionForSchema(context.schema),
    DATABASE_SSL: process.env.TEST_DATABASE_SSL ?? 'false',
    COOKIE_SECURE: 'false',
    DB_POOL_MAX: '12',
    PUBLIC_APP_URL: 'http://localhost:4173',
    MAIL_PROVIDER: 'file',
    ...environment,
  })
  const app = await buildApp({ config, pool: context.pool, mailer, ...(staticMapProvider ? { staticMapProvider } : {}) })
  try {
    return await work(app)
  } finally {
    await app.close()
  }
}

type InjectResponse = Awaited<ReturnType<FastifyInstance['inject']>>

export function sessionCookie(response: InjectResponse) {
  const header = response.headers['set-cookie']
  const value = Array.isArray(header) ? header[0] : header
  const match = /(?:^|;\s*)td_session=([^;]+)/.exec(value ?? '')
  if (!match?.[1]) throw new Error('Expected a session cookie in the response')
  return `td_session=${match[1]}`
}

export function temporaryEmail(prefix = 'user') {
  return `${prefix}-${randomUUID()}@example.test`
}

export function temporaryPassword() {
  return `Test-${randomBytes(18).toString('base64url')}-Password`
}

export async function insertInvite(
  pool: Pool,
  options: { code?: string; maxUses?: number; expiresAt?: Date; usedCount?: number } = {},
) {
  const code = options.code ?? createInviteCode()
  await pool.query(
    `INSERT INTO invite_codes (code_hash, label, max_uses, used_count, expires_at)
     VALUES ($1, 'disposable integration fixture', $2, $3, $4)`,
    [
      hashInviteCode(code),
      options.maxUses ?? 1,
      options.usedCount ?? 0,
      options.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
    ],
  )
  return code
}

export async function registerWithInvite(
  app: FastifyInstance,
  input: { email: string; password: string; inviteCode: string; displayName?: string },
) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: {
      email: input.email,
      password: input.password,
      inviteCode: input.inviteCode,
      displayName: input.displayName ?? 'Integration User',
    },
  })
}

export async function createUserWithSession(app: FastifyInstance, pool: Pool, displayName: string) {
  const email = temporaryEmail('fixture')
  const password = temporaryPassword()
  const inserted = await pool.query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, email_verified_at) VALUES ($1, $2, $3, now()) RETURNING id',
    [email, await hashPassword(password), displayName],
  )
  const userId = inserted.rows[0]?.id
  if (!userId) throw new Error('Unable to create a disposable user fixture')
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
  if (login.statusCode !== 200) throw new Error('Unable to log in a disposable user fixture')
  return { id: userId, email, cookie: sessionCookie(login), password }
}

export async function createTrip(app: FastifyInstance, cookie: string, days: unknown[] = []) {
  return app.inject({
    method: 'POST',
    url: '/api/trips',
    headers: { cookie },
    payload: {
      title: `Integration Trip ${randomUUID()}`,
      brief: { destination: '泉州', travelerCount: 2, budgetTotal: 3000 },
      days,
    },
  })
}

export function dayWithActivity() {
  return [{
    id: `day-${randomUUID()}`,
    dayIndex: 1,
    theme: 'Disposable integration route',
    activities: [{
      id: `activity-${randomUUID()}`,
      title: 'Disposable POI fixture',
      kind: 'other',
      time: '10:00',
      durationMinutes: 60,
      costAmount: null,
      costStatus: 'unknown',
      locationText: 'Temporary fixture only',
      locked: false,
      position: 0,
    }],
  }]
}
