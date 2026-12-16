import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import type { AppConfig } from '../config.js'
import { requireTripPermission } from '../lib/auth.js'
import { AppError } from '../lib/errors.js'
import { daysSchema, idSchema } from '../lib/schemas.js'
import type { StaticMapProvider } from '../providers/amap-static.js'
import { getStaticMapProvider } from '../providers/index.js'

export function registerMapRoutes(app: FastifyInstance, pool: Pool, config: AppConfig, provider?: StaticMapProvider) {
  app.get('/api/trips/:id/map.png', async (request, reply) => {
    const { id } = z.object({ id: idSchema }).parse(request.params)
    const query = z.object({
      dayId: z.string().trim().min(1).max(120),
      revision: z.coerce.number().int().positive().optional(),
    }).strict().parse(request.query)
    await requireTripPermission(pool, request, id, 'read')
    const result = await pool.query<{ days: unknown[] }>('SELECT days FROM trips WHERE id = $1', [id])
    const row = result.rows[0]
    if (!row) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
    const days = daysSchema.parse(row.days)
    const day = days.find((candidate) => candidate.id === query.dayId)
    if (!day) throw new AppError(404, 'MAP_DAY_NOT_FOUND', 'Requested map day was not found')
    const points = day.activities.flatMap((activity, index) => {
      if (activity.longitude === undefined || activity.latitude === undefined) return []
      return [{ longitude: activity.longitude, latitude: activity.latitude, position: index + 1 }]
    })
    if (points.length === 0) throw new AppError(422, 'MAP_NO_COORDINATES', 'No valid coordinates are available for this day')
    const image = await (provider ?? getStaticMapProvider(config)).renderPng(points)
    return reply
      .type('image/png')
      .header('cache-control', 'private, max-age=60')
      .header('content-length', String(image.byteLength))
      .send(image)
  })
}
