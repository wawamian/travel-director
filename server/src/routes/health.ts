import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { errorBody, toPublicError } from '../lib/errors.js'

export function registerHealthRoutes(app: FastifyInstance, pool: Pool) {
  app.get('/api/health', { logLevel: 'silent' }, async () => ({
    status: 'ok',
    service: 'travel-director-server',
    timestamp: new Date().toISOString(),
  }))

  app.get('/api/ready', { logLevel: 'silent' }, async (_request, reply) => {
    try {
      await pool.query('SELECT 1')
      return { status: 'ready' }
    } catch {
      return reply.code(503).send(errorBody('DATABASE_UNAVAILABLE', 'Database is not ready'))
    }
  })

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send(errorBody('NOT_FOUND', 'Route not found'))
  })

  app.setErrorHandler((error, request, reply) => {
    const publicError = toPublicError(error)
    if (publicError) return reply.code(publicError.statusCode).send(publicError.body)
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500
    if (statusCode === 429) {
      return reply.code(429).send(errorBody('RATE_LIMITED', 'Too many requests, please try again later'))
    }
    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send(errorBody('BAD_REQUEST', 'Invalid request'))
    }
    request.log.error({ requestId: request.id, errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Unhandled request error')
    return reply.code(500).send(errorBody('INTERNAL_ERROR', 'Internal server error'))
  })
}
