import type { PoolClient } from 'pg'
import { AppError } from './errors.js'

export function assertRevision(expectedRevision: number, actualRevision: number) {
  if (expectedRevision !== actualRevision) {
    throw new AppError(409, 'REVISION_CONFLICT', 'Trip was modified by someone else', {
      expectedRevision,
      actualRevision,
    })
  }
}

export async function lockTripForChange(client: PoolClient, tripId: string, expectedRevision: number) {
  const result = await client.query<{ revision: number }>('SELECT revision FROM trips WHERE id = $1 FOR UPDATE', [tripId])
  const row = result.rows[0]
  if (!row) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
  assertRevision(expectedRevision, row.revision)
  return row.revision
}

export async function bumpRevisionAndEvent(
  client: PoolClient,
  input: {
    tripId: string
    expectedRevision: number
    actorId: string
    type: string
    payload?: Record<string, unknown>
  },
) {
  const updated = await client.query<{ revision: number }>(
    `UPDATE trips
     SET revision = revision + 1, updated_at = now()
     WHERE id = $1 AND revision = $2
     RETURNING revision`,
    [input.tripId, input.expectedRevision],
  )
  const row = updated.rows[0]
  if (!row) throw new AppError(409, 'REVISION_CONFLICT', 'Trip was modified by someone else')
  await client.query(
    `INSERT INTO trip_events (trip_id, actor_id, event_type, payload, revision)
     VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [input.tripId, input.actorId, input.type, JSON.stringify(input.payload ?? {}), row.revision],
  )
  return row.revision
}
