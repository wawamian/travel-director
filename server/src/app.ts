import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import type { Pool } from 'pg'
import { loadConfig, type AppConfig } from './config.js'
import { createPool } from './db/pool.js'
import { createMailer } from './mail/index.js'
import type { Mailer } from './mail/types.js'
import { registerRequestOriginGuard } from './lib/request-origin.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerAccountRoutes } from './routes/account.js'
import { registerExportRoutes } from './routes/exports.js'
import type { StaticMapProvider } from './providers/amap-static.js'
import { registerMapRoutes } from './routes/map.js'
import { registerGenerationRoutes } from './routes/generate.js'
import { registerHealthRoutes } from './routes/health.js'
import { registerTripRoutes } from './routes/trips.js'

export interface BuildAppOptions {
  config?: AppConfig
  pool?: Pool
  mailer?: Mailer
  staticMapProvider?: StaticMapProvider
}

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config ?? loadConfig()
  const pool = options.pool ?? createPool(config)
  const mailer = options.mailer ?? createMailer(config)
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1_000_000,
    logger: {
      level: config.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
          'req.body.newPassword',
          'req.body.currentPassword',
          'req.body.inviteCode',
          'req.body.token',
          'res.headers.set-cookie',
        ],
        censor: '[Redacted]',
      },
    },
  })

  await app.register(cookie)
  registerRequestOriginGuard(app, config)
  if (config.CORS_ORIGINS.length > 0) {
    await app.register(cors, { origin: config.CORS_ORIGINS, credentials: true })
  }
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' })

  registerAuthRoutes(app, pool, config, mailer)
  registerTripRoutes(app, pool)
  registerGenerationRoutes(app, pool, config)
  registerExportRoutes(app, pool)
  registerAccountRoutes(app, pool, config)
  registerMapRoutes(app, pool, config, options.staticMapProvider)
  registerHealthRoutes(app, pool)

  if (!options.pool) app.addHook('onClose', async () => { await pool.end() })
  return app
}
