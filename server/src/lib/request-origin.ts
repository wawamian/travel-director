import type { FastifyInstance } from 'fastify'
import type { AppConfig } from '../config.js'
import { AppError } from './errors.js'

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

function normalizedOrigin(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

export function allowedRequestOrigins(config: AppConfig) {
  const values = [config.PUBLIC_APP_URL, ...config.CORS_ORIGINS]
  const origins = new Set<string>()
  for (const value of values) {
    const origin = normalizedOrigin(value)
    if (!origin) throw new Error('Invalid public or CORS origin configuration')
    origins.add(origin)
  }
  return origins
}

export function registerRequestOriginGuard(app: FastifyInstance, config: AppConfig) {
  const allowed = allowedRequestOrigins(config)
  app.addHook('onRequest', async (request) => {
    if (safeMethods.has(request.method) || !request.url.startsWith('/api')) return
    const origin = request.headers.origin
    const referer = request.headers.referer
    if (config.NODE_ENV !== 'production' && origin === undefined && referer === undefined) return

    const matches = (value: string | undefined) => {
      if (value === undefined) return true
      if (value === 'null' || value.trim() === '') return false
      const parsed = normalizedOrigin(value)
      return parsed !== null && allowed.has(parsed)
    }
    if (!matches(origin) || !matches(referer)) {
      throw new AppError(403, 'ORIGIN_FORBIDDEN', 'Request origin is not allowed')
    }
    if (origin === undefined && referer === undefined) {
      throw new AppError(403, 'ORIGIN_FORBIDDEN', 'Origin or Referer is required for write requests')
    }
  })
}
