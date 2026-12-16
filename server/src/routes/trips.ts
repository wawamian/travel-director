import type { FastifyInstance } from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { withTransaction } from '../db/pool.js'
import { requireTripPermission, requireUser } from '../lib/auth.js'
import { AppError } from '../lib/errors.js'
import { normalizeEmail } from '../lib/crypto.js'
import { assertRevision, bumpRevisionAndEvent, lockTripForChange } from '../lib/revision.js'
import {
  briefSchema,
  daysSchema,
  expectedRevisionSchema,
  idSchema,
  memberRoleInputSchema,
  tripStatusSchema,
} from '../lib/schemas.js'
import type { MemberRole } from '../lib/permissions.js'
import { assertTripVerificationComplete } from '../lib/verification.js'

interface TripRow {
  id: string
  owner_id: string
  title: string
  status: string
  brief: Record<string, unknown>
  plans: unknown[]
  days: unknown[]
  selected_plan_id: string | null
  revision: number
  created_at: Date
  updated_at: Date
  role?: MemberRole
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(120).default('未命名旅行'),
  brief: briefSchema.default({}),
  days: daysSchema.default([]),
}).strict()

const updateSchema = z.object({
  expectedRevision: expectedRevisionSchema,
  title: z.string().trim().min(1).max(120).optional(),
  status: tripStatusSchema.optional(),
  brief: briefSchema.optional(),
  days: daysSchema.optional(),
}).strict().refine((value) => ['title', 'status', 'brief', 'days'].some((key) => key in value), {
  message: 'At least one trip field is required',
})

const revisionBody = z.object({ expectedRevision: expectedRevisionSchema }).strict()
const inviteSchema = revisionBody.extend({
  email: z.string().trim().email().max(320),
  role: memberRoleInputSchema,
})
const voteSchema = revisionBody.extend({
  activityId: z.string().trim().min(1).max(120),
  value: z.enum(['must', 'like', 'neutral', 'dislike']),
})
const progressSchema = z.object({
  activityId: z.string().trim().min(1).max(120),
  completed: z.boolean(),
}).strict()
const deleteTripSchema = z.object({
  expectedRevision: expectedRevisionSchema,
  confirmation: z.literal('DELETE'),
}).strict()
const planSelectionSchema = revisionBody.extend({ planId: z.string().trim().min(1).max(120) })
const paramsSchema = z.object({ id: idSchema })
const memberParamsSchema = paramsSchema.extend({ userId: idSchema })

function serializeTrip(trip: TripRow) {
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
    ...(trip.role ? { role: trip.role } : {}),
  }
}

async function lockTripRow(client: PoolClient, tripId: string, expectedRevision: number) {
  const result = await client.query<TripRow>('SELECT * FROM trips WHERE id = $1 FOR UPDATE', [tripId])
  const trip = result.rows[0]
  if (!trip) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
  assertRevision(expectedRevision, trip.revision)
  return trip
}

async function insertEvent(
  client: PoolClient,
  tripId: string,
  actorId: string,
  type: string,
  revision: number,
  payload: Record<string, unknown> = {},
) {
  await client.query(
    `INSERT INTO trip_events (trip_id, actor_id, event_type, payload, revision)
     VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [tripId, actorId, type, JSON.stringify(payload), revision],
  )
}

async function getMember(client: PoolClient, tripId: string, userId: string) {
  const result = await client.query<{
    trip_id: string
    user_id: string
    role: MemberRole
    email: string
    display_name: string
    created_at: Date
  }>(
    `SELECT m.trip_id, m.user_id, m.role, u.email, u.display_name, m.created_at
     FROM trip_members m JOIN users u ON u.id = m.user_id
     WHERE m.trip_id = $1 AND m.user_id = $2`,
    [tripId, userId],
  )
  return result.rows[0]
}

function serializeMember(member: NonNullable<Awaited<ReturnType<typeof getMember>>>) {
  return {
    userId: member.user_id,
    email: member.email,
    displayName: member.display_name,
    role: member.role,
    joinedAt: member.created_at,
  }
}

export function registerTripRoutes(app: FastifyInstance, pool: Pool) {
  app.post('/api/trips', async (request, reply) => {
    const user = await requireUser(pool, request)
    const input = createSchema.parse(request.body)
    const trip = await withTransaction(pool, async (client) => {
      const inserted = await client.query<TripRow>(
        `INSERT INTO trips (owner_id, title, brief, days)
         VALUES ($1, $2, $3::jsonb, $4::jsonb)
         RETURNING *`,
        [user.id, input.title, JSON.stringify(input.brief), JSON.stringify(input.days)],
      )
      const created = inserted.rows[0]!
      await client.query(
        `INSERT INTO trip_members (trip_id, user_id, role, invited_by)
         VALUES ($1, $2, 'owner', $2)`,
        [created.id, user.id],
      )
      await insertEvent(client, created.id, user.id, 'trip.created', created.revision, { title: created.title })
      return created
    })
    return reply.code(201).send({ trip: { ...serializeTrip(trip), role: 'owner' } })
  })

  app.get('/api/trips', async (request) => {
    const user = await requireUser(pool, request)
    const result = await pool.query<TripRow>(
      `SELECT t.*, m.role FROM trips t
       JOIN trip_members m ON m.trip_id = t.id AND m.user_id = $1
       ORDER BY t.updated_at DESC LIMIT 100`,
      [user.id],
    )
    return { trips: result.rows.map(serializeTrip) }
  })

  app.get('/api/trips/:id', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const { role } = await requireTripPermission(pool, request, id, 'read')
    const result = await pool.query<TripRow>('SELECT * FROM trips WHERE id = $1', [id])
    const trip = result.rows[0]
    if (!trip) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
    return { trip: { ...serializeTrip(trip), role } }
  })

  app.delete('/api/trips/:id', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const input = deleteTripSchema.parse(request.body)
    await requireTripPermission(pool, request, id, 'delete')
    return withTransaction(pool, async (client) => {
      await lockTripRow(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'delete')
      const deleted = await client.query(
        'DELETE FROM trips WHERE id = $1 AND revision = $2 RETURNING id',
        [id, input.expectedRevision],
      )
      if (deleted.rowCount !== 1) throw new AppError(409, 'REVISION_CONFLICT', 'Trip was modified before deletion')
      return { deleted: true }
    })
  })

  app.patch('/api/trips/:id', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const input = updateSchema.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'update')
    const trip = await withTransaction(pool, async (client) => {
      const current = await lockTripRow(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'update')
      const nextDays = input.days ?? current.days
      if (input.status === 'confirmed') assertTripVerificationComplete(nextDays)
      const nextStatus = input.days && current.status === 'confirmed' && input.status !== 'confirmed'
        ? 'planning'
        : input.status ?? current.status
      const changedFields = ['title', 'status', 'brief', 'days'].filter((key) => key in input)
      if (nextStatus !== current.status && !changedFields.includes('status')) changedFields.push('status')
      const updated = await client.query<TripRow>(
        `UPDATE trips SET title = $3, status = $4, brief = $5::jsonb, days = $6::jsonb,
         revision = revision + 1, updated_at = now()
         WHERE id = $1 AND revision = $2 RETURNING *`,
        [
          id,
          input.expectedRevision,
          input.title ?? current.title,
          nextStatus,
          JSON.stringify(input.brief ?? current.brief),
          JSON.stringify(nextDays),
        ],
      )
      const next = updated.rows[0]
      if (!next) throw new AppError(409, 'REVISION_CONFLICT', 'Trip was modified by someone else')
      await insertEvent(client, id, user.id, 'trip.updated', next.revision, { changedFields })
      return next
    })
    return { trip: serializeTrip(trip) }
  })

  app.post('/api/trips/:id/plan-selection', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const input = planSelectionSchema.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'update')
    const trip = await withTransaction(pool, async (client) => {
      const current = await lockTripRow(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'update')
      const plan = current.plans.find((candidate) => {
        return typeof candidate === 'object' && candidate && 'id' in candidate && candidate.id === input.planId
      }) as { days?: unknown[] } | undefined
      if (!plan) throw new AppError(404, 'PLAN_NOT_FOUND', 'Plan not found in this trip')
      const selectedDays = daysSchema.parse(plan.days ?? [])
      const updated = await client.query<TripRow>(
        `UPDATE trips SET selected_plan_id = $3, days = $4::jsonb, status = 'planning',
         revision = revision + 1, updated_at = now()
         WHERE id = $1 AND revision = $2 RETURNING *`,
        [id, input.expectedRevision, input.planId, JSON.stringify(selectedDays)],
      )
      const next = updated.rows[0]
      if (!next) throw new AppError(409, 'REVISION_CONFLICT', 'Trip was modified by someone else')
      await insertEvent(client, id, user.id, 'plan.selected', next.revision, { planId: input.planId })
      return next
    })
    return { trip: serializeTrip(trip) }
  })

  app.get('/api/trips/:id/members', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    await requireTripPermission(pool, request, id, 'read')
    const result = await pool.query(
      `SELECT m.trip_id, m.user_id, m.role, u.email, u.display_name, m.created_at
       FROM trip_members m JOIN users u ON u.id = m.user_id
       WHERE m.trip_id = $1 ORDER BY m.created_at`,
      [id],
    )
    return { members: result.rows.map((member) => serializeMember(member)) }
  })

  app.post('/api/trips/:id/members', async (request, reply) => {
    const { id } = paramsSchema.parse(request.params)
    const input = inviteSchema.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'invite')
    const email = normalizeEmail(input.email)
    const result = await withTransaction(pool, async (client) => {
      await lockTripForChange(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'invite')
      const targetResult = await client.query<{ id: string; email_verified_at: Date | null }>('SELECT id, email_verified_at FROM users WHERE lower(email) = lower($1)', [email])
      const target = targetResult.rows[0]
      if (!target) throw new AppError(404, 'REGISTERED_USER_NOT_FOUND', 'No registered user has this email')
      if (!target.email_verified_at) throw new AppError(400, 'MEMBER_EMAIL_NOT_VERIFIED', 'Only users with verified email can be invited')
      if (await getMember(client, id, target.id)) throw new AppError(409, 'MEMBER_EXISTS', 'User is already a trip member')
      await client.query(
        `INSERT INTO trip_members (trip_id, user_id, role, invited_by)
         VALUES ($1, $2, $3, $4)`,
        [id, target.id, input.role, user.id],
      )
      const revision = await bumpRevisionAndEvent(client, {
        tripId: id, expectedRevision: input.expectedRevision, actorId: user.id,
        type: 'member.added', payload: { userId: target.id, role: input.role },
      })
      return { member: await getMember(client, id, target.id), revision }
    })
    return reply.code(201).send({ member: serializeMember(result.member!), revision: result.revision })
  })

  app.patch('/api/trips/:id/members/:userId', async (request) => {
    const { id, userId } = memberParamsSchema.parse(request.params)
    const input = revisionBody.extend({ role: memberRoleInputSchema }).parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'change_role')
    return withTransaction(pool, async (client) => {
      await lockTripForChange(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'change_role')
      const target = await getMember(client, id, userId)
      if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Trip member not found')
      if (target.role === 'owner') throw new AppError(403, 'CANNOT_CHANGE_OWNER', 'Owner role cannot be changed')
      await client.query('UPDATE trip_members SET role = $3 WHERE trip_id = $1 AND user_id = $2', [id, userId, input.role])
      const revision = await bumpRevisionAndEvent(client, {
        tripId: id, expectedRevision: input.expectedRevision, actorId: user.id,
        type: 'member.role_changed', payload: { userId, role: input.role },
      })
      return { member: serializeMember((await getMember(client, id, userId))!), revision }
    })
  })

  app.delete('/api/trips/:id/members/:userId', async (request) => {
    const { id, userId } = memberParamsSchema.parse(request.params)
    const input = revisionBody.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'remove')
    return withTransaction(pool, async (client) => {
      await lockTripForChange(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'remove')
      const target = await getMember(client, id, userId)
      if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Trip member not found')
      if (target.role === 'owner') throw new AppError(403, 'CANNOT_REMOVE_OWNER', 'Trip owner cannot be removed')
      await client.query('DELETE FROM trip_members WHERE trip_id = $1 AND user_id = $2', [id, userId])
      const revision = await bumpRevisionAndEvent(client, {
        tripId: id, expectedRevision: input.expectedRevision, actorId: user.id,
        type: 'member.removed', payload: { userId },
      })
      return { removed: true, revision }
    })
  })

  app.put('/api/trips/:id/votes', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const input = voteSchema.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'vote')
    return withTransaction(pool, async (client) => {
      const current = await lockTripRow(client, id, input.expectedRevision)
      await requireTripPermission(client, request, id, 'vote')
      const days = daysSchema.parse(current.days)
      const exists = days.some((day) => day.activities.some((activity) => activity.id === input.activityId))
      if (!exists) throw new AppError(404, 'ACTIVITY_NOT_FOUND', 'Activity not found in selected trip days')
      await client.query(
        `INSERT INTO trip_votes (trip_id, activity_id, user_id, value)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (trip_id, activity_id, user_id)
         DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [id, input.activityId, user.id, input.value],
      )
      const revision = await bumpRevisionAndEvent(client, {
        tripId: id, expectedRevision: input.expectedRevision, actorId: user.id,
        type: 'vote.cast', payload: { activityId: input.activityId, value: input.value },
      })
      return { vote: { activityId: input.activityId, value: input.value }, revision }
    })
  })

  app.get('/api/trips/:id/progress', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const { user } = await requireTripPermission(pool, request, id, 'read')
    const result = await pool.query(
      'SELECT activity_id, completed_at FROM trip_progress WHERE trip_id = $1 AND user_id = $2 ORDER BY completed_at',
      [id, user.id],
    )
    return { progress: result.rows.map((item) => ({ activityId: item.activity_id, completedAt: item.completed_at })) }
  })

  app.put('/api/trips/:id/progress', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    const input = progressSchema.parse(request.body)
    const { user } = await requireTripPermission(pool, request, id, 'read')
    return withTransaction(pool, async (client) => {
      const trip = await client.query<{ days: unknown[] }>('SELECT days FROM trips WHERE id = $1 FOR UPDATE', [id])
      if (!trip.rows[0]) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
      await requireTripPermission(client, request, id, 'read')
      const days = daysSchema.parse(trip.rows[0].days)
      const exists = days.some((day) => day.activities.some((activity) => activity.id === input.activityId))
      if (!exists) throw new AppError(404, 'ACTIVITY_NOT_FOUND', 'Activity not found in selected trip days')
      if (!input.completed) {
        await client.query('DELETE FROM trip_progress WHERE trip_id = $1 AND user_id = $2 AND activity_id = $3', [id, user.id, input.activityId])
        return { progress: { activityId: input.activityId, completed: false, completedAt: null } }
      }
      const saved = await client.query<{ completed_at: Date }>(
        `INSERT INTO trip_progress (trip_id, user_id, activity_id, completed_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (trip_id, user_id, activity_id)
         DO UPDATE SET completed_at = now()
         RETURNING completed_at`,
        [id, user.id, input.activityId],
      )
      return { progress: { activityId: input.activityId, completed: true, completedAt: saved.rows[0]!.completed_at } }
    })
  })

  app.get('/api/trips/:id/votes', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    await requireTripPermission(pool, request, id, 'read')
    const result = await pool.query(
      'SELECT activity_id, user_id, value, updated_at FROM trip_votes WHERE trip_id = $1 ORDER BY activity_id, user_id',
      [id],
    )
    return { votes: result.rows.map((vote) => ({ activityId: vote.activity_id, userId: vote.user_id, value: vote.value, updatedAt: vote.updated_at })) }
  })

  app.get('/api/trips/:id/events', async (request) => {
    const { id } = paramsSchema.parse(request.params)
    await requireTripPermission(pool, request, id, 'read')
    const query = z.object({
      afterId: z.coerce.number().int().nonnegative().default(0),
      limit: z.coerce.number().int().min(1).max(200).default(100),
    }).parse(request.query)
    const [events, trip] = await Promise.all([
      pool.query(
        `SELECT id, actor_id, event_type, payload, revision, created_at
         FROM trip_events WHERE trip_id = $1 AND id > $2 ORDER BY id LIMIT $3`,
        [id, query.afterId, query.limit],
      ),
      pool.query<{ revision: number }>('SELECT revision FROM trips WHERE id = $1', [id]),
    ])
    return {
      events: events.rows.map((event) => ({
        id: String(event.id), actorId: event.actor_id, type: event.event_type,
        payload: event.payload, revision: event.revision, createdAt: event.created_at,
      })),
      latestRevision: trip.rows[0]?.revision,
    }
  })
}
