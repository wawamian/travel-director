import type { FastifyInstance } from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import type { AppConfig } from '../config.js'
import { withTransaction } from '../db/pool.js'
import { requireTripPermission, requireUser } from '../lib/auth.js'
import { AppError } from '../lib/errors.js'
import { can, type MemberRole } from '../lib/permissions.js'
import { assertRevision } from '../lib/revision.js'
import { briefSchema, expectedRevisionSchema, idSchema } from '../lib/schemas.js'
import { serializeGenerationJob, type GenerationJobRow } from '../generation/job.js'

const generationSchema = z.object({
  expectedRevision: expectedRevisionSchema,
  destination: z.string().trim().min(1).max(120).optional(),
  keywords: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  idempotencyKey: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
}).strict()

async function assertJobCreatorPermission(client: PoolClient, tripId: string, userId: string) {
  const result = await client.query<{ role: MemberRole }>(
    'SELECT role FROM trip_members WHERE trip_id = $1 AND user_id = $2',
    [tripId, userId],
  )
  const role = result.rows[0]?.role
  if (!role) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
  if (!can(role, 'update')) throw new AppError(403, 'FORBIDDEN', 'Insufficient trip permission')
}

export function registerGenerationRoutes(app: FastifyInstance, pool: Pool, config: AppConfig) {
  app.post('/api/trips/:id/generate', async (request, reply) => {
    const { id } = z.object({ id: idSchema }).parse(request.params)
    const input = generationSchema.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'update')
    const result = await withTransaction(pool, async (client) => {
      const tripResult = await client.query<{ revision: number; brief: Record<string, unknown> }>(
        'SELECT revision, brief FROM trips WHERE id = $1 FOR UPDATE',
        [id],
      )
      const trip = tripResult.rows[0]
      if (!trip) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
      await assertJobCreatorPermission(client, id, user.id)
      const existing = await client.query<GenerationJobRow>(
        'SELECT * FROM generation_jobs WHERE trip_id = $1 AND idempotency_key = $2',
        [id, input.idempotencyKey],
      )
      if (existing.rows[0]) return { job: existing.rows[0], replayed: true }

      assertRevision(input.expectedRevision, trip.revision)
      const brief = briefSchema.parse(trip.brief)
      const destination = input.destination ?? (typeof brief.destination === 'string' ? brief.destination : '')
      if (!destination) throw new AppError(400, 'DESTINATION_REQUIRED', 'A destination is required for generation')
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`generation-user:${user.id}`])
      const quota = await client.query<{ user_count: number; trip_count: number }>(
        `SELECT
           (SELECT count(*)::int FROM generation_jobs WHERE user_id = $1 AND created_at > now() - interval '24 hours') AS user_count,
           (SELECT count(*)::int FROM generation_jobs WHERE trip_id = $2 AND created_at > now() - interval '1 hour') AS trip_count`,
        [user.id, id],
      )
      const counts = quota.rows[0]!
      if (counts.user_count >= config.GENERATION_USER_DAILY_LIMIT) {
        throw new AppError(429, 'GENERATION_QUOTA_EXCEEDED', 'User generation quota exceeded', { scope: 'user', limit: config.GENERATION_USER_DAILY_LIMIT, windowSeconds: 86400 })
      }
      if (counts.trip_count >= config.GENERATION_TRIP_HOURLY_LIMIT) {
        throw new AppError(429, 'GENERATION_QUOTA_EXCEEDED', 'Trip generation quota exceeded', { scope: 'trip', limit: config.GENERATION_TRIP_HOURLY_LIMIT, windowSeconds: 3600 })
      }
      const inserted = await client.query<GenerationJobRow>(
        `INSERT INTO generation_jobs (trip_id, user_id, idempotency_key, expected_revision, destination, keywords)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)
         RETURNING *`,
        [id, user.id, input.idempotencyKey, input.expectedRevision, destination, JSON.stringify(input.keywords)],
      )
      return { job: inserted.rows[0]!, replayed: false }
    })
    if (!result.replayed) reply.header('location', `/api/generation-jobs/${result.job.id}`)
    return reply.code(202).send({ job: serializeGenerationJob(result.job) })
  })

  app.get('/api/generation-jobs/:jobId', async (request) => {
    const { jobId } = z.object({ jobId: idSchema }).parse(request.params)
    const user = await requireUser(pool, request)
    const result = await pool.query<GenerationJobRow>(
      `SELECT j.* FROM generation_jobs j
       JOIN trip_members m ON m.trip_id = j.trip_id AND m.user_id = $2
       WHERE j.id = $1`,
      [jobId, user.id],
    )
    const job = result.rows[0]
    if (!job) throw new AppError(404, 'GENERATION_JOB_NOT_FOUND', 'Generation job not found')
    return { job: serializeGenerationJob(job) }
  })
}
