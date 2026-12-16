import type { FastifyReply, FastifyRequest } from 'fastify'
import type { DbClient } from '../db/pool.js'
import { AppError } from './errors.js'
import { hashToken } from './crypto.js'
import { can, type MemberRole, type TripAction } from './permissions.js'

export const SESSION_COOKIE = 'td_session'

export interface AuthUser {
  id: string
  email: string
  displayName: string
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser
  }
}

export function readSessionToken(request: FastifyRequest) {
  return request.cookies[SESSION_COOKIE]
}

export async function getOptionalUser(pool: DbClient, request: FastifyRequest): Promise<AuthUser | null> {
  const token = readSessionToken(request)
  if (!token) return null
  const result = await pool.query<{
    id: string
    email: string
    display_name: string
  }>(
    `SELECT u.id, u.email, u.display_name
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.email_verified_at IS NOT NULL`,
    [hashToken(token)],
  )
  const user = result.rows[0]
  if (!user) return null
  await pool.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [hashToken(token)])
  return { id: user.id, email: user.email, displayName: user.display_name }
}

export async function requireUser(pool: DbClient, request: FastifyRequest) {
  const user = await getOptionalUser(pool, request)
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required')
  request.authUser = user
  return user
}

export async function requireTripPermission(
  pool: DbClient,
  request: FastifyRequest,
  tripId: string,
  action: TripAction,
) {
  const user = await requireUser(pool, request)
  const result = await pool.query<{ role: MemberRole }>(
    'SELECT role FROM trip_members WHERE trip_id = $1 AND user_id = $2',
    [tripId, user.id],
  )
  const membership = result.rows[0]
  if (!membership) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip not found')
  if (!can(membership.role, action)) throw new AppError(403, 'FORBIDDEN', 'Insufficient trip permission')
  return { user, role: membership.role }
}

export function setSessionCookie(reply: FastifyReply, token: string, maxAgeSeconds: number, secure: boolean) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: maxAgeSeconds,
  })
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean) {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure })
}
