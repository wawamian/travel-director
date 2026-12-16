import assert from 'node:assert/strict'

export function evaluateProduction(env) {
  const errors = []
  const warnings = []
  const requireValue = (key, message = `${key} is required`) => {
    if (!env[key]?.trim()) errors.push(message)
  }
  const httpsUrl = (key) => {
    const value = env[key]?.trim()
    if (!value) return errors.push(`${key} is required`)
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:') errors.push(`${key} must use HTTPS`)
    } catch {
      errors.push(`${key} must be a valid URL`)
    }
  }

  if (env.VITE_DEMO_ENABLED !== 'false') errors.push('VITE_DEMO_ENABLED must be false')
  if (env.COOKIE_SECURE !== 'true') errors.push('COOKIE_SECURE must be true')
  if (!env.SITE_ADDRESS || env.SITE_ADDRESS.includes(':80') || /localhost|127\.0\.0\.1/.test(env.SITE_ADDRESS)) {
    errors.push('SITE_ADDRESS must be the public production domain')
  }
  for (const key of ['VITE_OPERATOR_NAME', 'VITE_SUPPORT_EMAIL', 'VITE_MODEL_PROVIDER_NAME', 'VITE_MAP_PROVIDER_NAME', 'VITE_ICP_NUMBER']) {
    requireValue(key)
  }
  if (!env.VITE_PSB_NUMBER) warnings.push('VITE_PSB_NUMBER is not configured; track the applicable post-launch filing deadline')

  httpsUrl('PUBLIC_APP_URL')
  try {
    const app = new URL(env.PUBLIC_APP_URL)
    if (app.pathname !== '/' || app.search || app.hash) errors.push('PUBLIC_APP_URL must be an origin without path/query/hash')
    if (env.SITE_ADDRESS && app.host !== env.SITE_ADDRESS.replace(/^https?:\/\//, '').replace(/\/$/, '')) {
      errors.push('PUBLIC_APP_URL host must match SITE_ADDRESS')
    }
  } catch {
    // The HTTPS check already records the actionable field error.
  }

  if (env.MAIL_PROVIDER !== 'smtp') errors.push('MAIL_PROVIDER must be smtp')
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) requireValue(key)
  if (env.SMTP_FROM && !env.SMTP_FROM.includes('@')) errors.push('SMTP_FROM must be a valid sender address')
  httpsUrl('AMAP_API_BASE')
  httpsUrl('LLM_BASE_URL')
  for (const key of ['AMAP_WEB_SERVICE_KEY', 'LLM_API_KEY', 'LLM_MODEL']) requireValue(key)

  try {
    const database = new URL(env.DATABASE_URL)
    if (!['postgres:', 'postgresql:'].includes(database.protocol)) errors.push('DATABASE_URL must be PostgreSQL')
    const localContainer = ['postgres', 'localhost', '127.0.0.1'].includes(database.hostname)
    if (!localContainer && env.DATABASE_SSL !== 'true') errors.push('DATABASE_SSL must be true for a remote managed database')
  } catch {
    errors.push('DATABASE_URL must be a valid PostgreSQL URL')
  }

  for (const key of ['GENERATION_USER_DAILY_LIMIT', 'GENERATION_TRIP_HOURLY_LIMIT', 'GENERATION_WORKER_CONCURRENCY', 'GENERATION_ROUTE_CONCURRENCY']) {
    const value = Number(env[key])
    if (!Number.isInteger(value) || value < 1 || value > 100) errors.push(`${key} must be an integer from 1 to 100`)
  }
  if (env.GENERATION_WORKER_ENABLED !== 'true') errors.push('GENERATION_WORKER_ENABLED must be true')
  if (env.CORS_ORIGIN?.includes('*')) errors.push('CORS_ORIGIN cannot contain a wildcard')

  return { ok: errors.length === 0, errors, warnings }
}

function selfTest() {
  const valid = {
    VITE_DEMO_ENABLED: 'false', COOKIE_SECURE: 'true', SITE_ADDRESS: 'travel.example.com',
    PUBLIC_APP_URL: 'https://travel.example.com', VITE_OPERATOR_NAME: 'Example Operator',
    VITE_SUPPORT_EMAIL: 'support@example.com', VITE_MODEL_PROVIDER_NAME: 'Example Model',
    VITE_MAP_PROVIDER_NAME: 'Example Map', VITE_ICP_NUMBER: 'ICP-test-placeholder',
    MAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587',
    SMTP_USER: 'mailer', SMTP_PASSWORD: 'self-test-only', SMTP_FROM: 'mail@example.com',
    AMAP_API_BASE: 'https://restapi.amap.com', AMAP_WEB_SERVICE_KEY: 'self-test-only',
    LLM_BASE_URL: 'https://model.example.com/v1', LLM_API_KEY: 'self-test-only', LLM_MODEL: 'model',
    DATABASE_URL: 'postgresql://user:password@private-db.example.com/travel_director', DATABASE_SSL: 'true',
    GENERATION_USER_DAILY_LIMIT: '5', GENERATION_TRIP_HOURLY_LIMIT: '3',
    GENERATION_WORKER_CONCURRENCY: '2', GENERATION_ROUTE_CONCURRENCY: '3', GENERATION_WORKER_ENABLED: 'true',
  }
  assert.equal(evaluateProduction(valid).ok, true)
  const invalid = { ...valid, VITE_DEMO_ENABLED: 'true', PUBLIC_APP_URL: 'http://travel.example.com', SMTP_PASSWORD: '' }
  const result = evaluateProduction(invalid)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.includes('VITE_DEMO_ENABLED')))
  assert.ok(result.errors.some((error) => error.includes('PUBLIC_APP_URL')))
  assert.ok(result.errors.some((error) => error.includes('SMTP_PASSWORD')))
  return { validConfiguration: 'accepted without exposing values', invalidConfiguration: 'rejected with actionable fields' }
}

if (process.argv.includes('--self-test')) {
  console.log(JSON.stringify({ ok: true, mode: 'self-test', checks: selfTest() }, null, 2))
} else {
  const result = evaluateProduction(process.env)
  console.log(JSON.stringify(result, null, 2))
  if (!result.ok) process.exitCode = 1
}
