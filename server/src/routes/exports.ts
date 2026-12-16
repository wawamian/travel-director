import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import { requireTripPermission, requireUser } from '../lib/auth.js'
import { AppError } from '../lib/errors.js'
import { idSchema } from '../lib/schemas.js'
import type { MemberRole } from '../lib/permissions.js'

function exportMeta() {
  return { formatVersion: 1, exportedAt: new Date().toISOString(), aiAssisted: true }
}

function tripData(trip: Record<string, unknown>, role?: MemberRole) {
  return {
    id: trip.id,
    ownerId: trip.owner_id,
    title: trip.title,
    status: trip.status,
    brief: trip.brief,
    plans: trip.plans,
    days: trip.days,
    selectedPlanId: trip.selected_plan_id,
    revision: trip.revision,
    createdAt: trip.created_at,
    updatedAt: trip.updated_at,
    ...(role ? { role } : {}),
  }
}

export function registerExportRoutes(app: FastifyInstance, pool: Pool) {
  app.get('/api/account/export', async (request, reply) => {
    const user = await requireUser(pool, request)
    const [account, trips, votes, progress] = await Promise.all([
      pool.query(
        'SELECT id, email, display_name, email_verified_at, created_at FROM users WHERE id = $1',
        [user.id],
      ),
      pool.query(
        `SELECT t.*, m.role FROM trips t JOIN trip_members m ON m.trip_id = t.id AND m.user_id = $1
         ORDER BY t.updated_at DESC`,
        [user.id],
      ),
      pool.query(
        `SELECT trip_id, activity_id, value, updated_at FROM trip_votes WHERE user_id = $1 ORDER BY updated_at DESC`,
        [user.id],
      ),
      pool.query(
        `SELECT trip_id, activity_id, completed_at FROM trip_progress WHERE user_id = $1 ORDER BY completed_at DESC`,
        [user.id],
      ),
    ])
    const row = account.rows[0]
    if (!row) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found')
    reply.header('content-disposition', 'attachment; filename="travel-director-account-export.json"')
    return {
      meta: exportMeta(),
      account: {
        id: row.id, email: row.email, displayName: row.display_name,
        emailVerifiedAt: row.email_verified_at, createdAt: row.created_at,
      },
      trips: trips.rows.map((trip) => tripData(trip, trip.role)),
      votes: votes.rows.map((vote) => ({ tripId: vote.trip_id, activityId: vote.activity_id, value: vote.value, updatedAt: vote.updated_at })),
      progress: progress.rows.map((item) => ({ tripId: item.trip_id, activityId: item.activity_id, completedAt: item.completed_at })),
    }
  })

  app.get('/api/trips/:id/export', async (request, reply) => {
    const { id } = z.object({ id: idSchema }).parse(request.params)
    const { user, role } = await requireTripPermission(pool, request, id, 'read')
    const tripResult = await pool.query('SELECT * FROM trips WHERE id = $1', [id])
    const trip = tripResult.rows[0]
    if (!trip) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
    const [members, votes, progress] = await Promise.all([
      pool.query(
        `SELECT u.display_name, m.role FROM trip_members m JOIN users u ON u.id = m.user_id
         WHERE m.trip_id = $1 ORDER BY m.created_at`,
        [id],
      ),
      pool.query(
        'SELECT activity_id, user_id, value, updated_at FROM trip_votes WHERE trip_id = $1 ORDER BY activity_id, user_id',
        [id],
      ),
      pool.query(
        'SELECT activity_id, completed_at FROM trip_progress WHERE trip_id = $1 AND user_id = $2 ORDER BY completed_at',
        [id, user.id],
      ),
    ])
    reply.header('content-disposition', `attachment; filename="travel-director-trip-${id}.json"`)
    return {
      meta: exportMeta(),
      trip: tripData(trip, role),
      members: members.rows.map((member) => ({ displayName: member.display_name, role: member.role })),
      votes: votes.rows.map((vote) => ({ activityId: vote.activity_id, userId: vote.user_id, value: vote.value, updatedAt: vote.updated_at })),
      progress: progress.rows.map((item) => ({ activityId: item.activity_id, completedAt: item.completed_at })),
    }
  })
}
