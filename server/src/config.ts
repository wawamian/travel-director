import 'dotenv/config'
import { z } from 'zod'

const booleanValue = z.enum(['true', 'false']).transform((value) => value === 'true')
const optionalText = z.preprocess(
  (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.string().trim().min(1).optional(),
)
const optionalUrl = z.preprocess(
  (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.string().url().optional(),
)

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: booleanValue.default('false'),
  DATABASE_URL: z.string().url().startsWith('postgres'),
  DATABASE_SSL: booleanValue.default('false'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  MIGRATIONS_DIR: z.string().default('migrations'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(180).default(30),
  COOKIE_SECURE: booleanValue.optional(),
  CORS_ORIGIN: z.string().optional(),
  PUBLIC_APP_URL: optionalUrl,
  MAIL_PROVIDER: z.enum(['smtp', 'file']).optional(),
  SMTP_HOST: optionalText,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: booleanValue.default('false'),
  SMTP_USER: optionalText,
  SMTP_PASSWORD: optionalText,
  SMTP_FROM: optionalText,
  FILE_MAIL_OUTBOX: z.string().default('.mail-outbox'),
  HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  AMAP_WEB_SERVICE_KEY: optionalText,
  AMAP_API_BASE: z.string().url().default('https://restapi.amap.com'),
  LLM_API_KEY: optionalText,
  LLM_BASE_URL: optionalUrl,
  LLM_MODEL: optionalText,
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  GENERATION_USER_DAILY_LIMIT: z.coerce.number().int().min(1).max(100).default(5),
  GENERATION_TRIP_HOURLY_LIMIT: z.coerce.number().int().min(1).max(100).default(3),
  GENERATION_MODEL_MAX_TOKENS: z.coerce.number().int().min(256).max(32000).default(4000),
  GENERATION_ROUTE_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),
  GENERATION_WORKER_ENABLED: booleanValue.default('true'),
  GENERATION_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  GENERATION_WORKER_POLL_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  GENERATION_HEARTBEAT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  GENERATION_JOB_STALE_MS: z.coerce.number().int().min(5000).max(3600000).default(120000),
})

export type AppConfig = ReturnType<typeof loadConfig>

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(env)
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')
    throw new Error(`Invalid or missing environment variables: ${fields}`)
  }
  const value = parsed.data
  const production = value.NODE_ENV === 'production'
  const mailProvider = value.MAIL_PROVIDER ?? (production ? 'smtp' : 'file')
  const publicAppUrl = value.PUBLIC_APP_URL ?? (production ? undefined : 'http://localhost:4173')
  const missing: string[] = []
  if (!publicAppUrl) missing.push('PUBLIC_APP_URL')
  if (production && mailProvider !== 'smtp') missing.push('MAIL_PROVIDER=smtp')
  if (mailProvider === 'smtp') {
    for (const field of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'] as const) {
      if (!value[field]) missing.push(field)
    }
  }
  if (missing.length > 0) throw new Error(`Invalid or missing environment variables: ${missing.join(', ')}`)
  const appUrl = new URL(publicAppUrl!)
  if (production && appUrl.protocol !== 'https:') {
    throw new Error('PUBLIC_APP_URL must use HTTPS in production')
  }
  if (production && new URL(value.AMAP_API_BASE).protocol !== 'https:') {
    throw new Error('AMAP_API_BASE must use HTTPS in production')
  }
  if (production && value.LLM_BASE_URL && new URL(value.LLM_BASE_URL).protocol !== 'https:') {
    throw new Error('LLM_BASE_URL must use HTTPS in production')
  }
  return {
    ...value,
    MAIL_PROVIDER: mailProvider,
    PUBLIC_APP_URL: appUrl.toString(),
    COOKIE_SECURE: value.COOKIE_SECURE ?? production,
    CORS_ORIGINS: value.CORS_ORIGIN?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [],
  }
}
