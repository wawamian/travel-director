import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import type { AppConfig } from '../config.js'
import { withTransaction } from '../db/pool.js'
import { passwordResetUrl, verificationUrl } from '../mail/index.js'
import type { Mailer } from '../mail/types.js'
import { clearSessionCookie, readSessionToken, requireUser, setSessionCookie } from '../lib/auth.js'
import {
  createEmailVerificationToken,
  createPasswordResetToken,
  createSessionToken,
  hashInviteCode,
  hashPassword,
  hashToken,
  normalizeEmail,
  verifyPasswordOrDummy,
} from '../lib/crypto.js'
import { AppError } from '../lib/errors.js'

const registerSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(12).max(128),
  inviteCode: z.string().trim().min(8).max(80),
  displayName: z.string().trim().min(1).max(40),
}).strict()
const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
}).strict()
const verifyEmailSchema = z.object({
  userId: z.string().uuid(),
  token: z.string().trim().min(20).max(200),
}).strict()
const resendSchema = z.object({ email: z.string().trim().email().max(320) }).strict()
const resetPasswordSchema = z.object({
  userId: z.string().uuid(),
  token: z.string().trim().min(20).max(200),
  newPassword: z.string().min(12).max(128),
}).strict()

interface UserRow {
  id: string
  email: string
  display_name: string
}

function publicUser(user: UserRow) {
  return { id: user.id, email: user.email, displayName: user.display_name }
}

async function insertVerificationToken(client: PoolClient, userId: string, token: string, ttlHours: number) {
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000)
  await client.query(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, hashToken(token), expiresAt],
  )
}

async function deliverRegistrationEmail(mailer: Mailer, config: AppConfig, user: UserRow, token: string) {
  try {
    await mailer.sendVerificationEmail({
      to: user.email,
      displayName: user.display_name,
      verificationUrl: verificationUrl(config, user.id, token),
    })
  } catch {
    throw new AppError(502, 'EMAIL_DELIVERY_FAILED', 'Verification email could not be delivered; use the resend endpoint')
  }
}

export function registerAuthRoutes(app: FastifyInstance, pool: Pool, config: AppConfig, mailer: Mailer) {
  const sessionTtlSeconds = config.SESSION_TTL_DAYS * 24 * 60 * 60

  app.post('/api/auth/register', { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } }, async (request, reply) => {
    const input = registerSchema.parse(request.body)
    const email = normalizeEmail(input.email)
    const passwordHash = await hashPassword(input.password)
    const emailToken = createEmailVerificationToken()

    try {
      const user = await withTransaction(pool, async (client) => {
        const invite = await client.query<{ id: string }>(
          `SELECT id FROM invite_codes
           WHERE code_hash = $1 AND expires_at > now() AND used_count < max_uses
           FOR UPDATE`,
          [hashInviteCode(input.inviteCode)],
        )
        const inviteId = invite.rows[0]?.id
        if (!inviteId) throw new AppError(400, 'INVITE_INVALID', 'Invite code is invalid, expired, or exhausted')
        const existing = await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email])
        if (existing.rowCount !== 0) throw new AppError(409, 'EMAIL_REGISTERED', 'Email is already registered')
        const inserted = await client.query<UserRow>(
          `INSERT INTO users (email, password_hash, display_name)
           VALUES ($1, $2, $3)
           RETURNING id, email, display_name`,
          [email, passwordHash, input.displayName],
        )
        const created = inserted.rows[0]!
        const consumed = await client.query(
          `UPDATE invite_codes SET used_count = used_count + 1
           WHERE id = $1 AND expires_at > now() AND used_count < max_uses`,
          [inviteId],
        )
        if (consumed.rowCount !== 1) throw new AppError(400, 'INVITE_INVALID', 'Invite code is no longer available')
        await insertVerificationToken(client, created.id, emailToken, config.EMAIL_VERIFICATION_TTL_HOURS)
        return created
      })
      await deliverRegistrationEmail(mailer, config, user, emailToken)
      return reply.code(202).send({ verificationRequired: true, email: user.email })
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === '23505' && 'constraint' in error && error.constraint === 'users_email_lower_unique') {
        throw new AppError(409, 'EMAIL_REGISTERED', 'Email is already registered')
      }
      throw error
    }
  })

  app.post('/api/auth/verify-email', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request, reply) => {
    const input = verifyEmailSchema.parse(request.body)
    const sessionToken = createSessionToken()
    const sessionExpiresAt = new Date(Date.now() + sessionTtlSeconds * 1000)
    const user = await withTransaction(pool, async (client) => {
      const userResult = await client.query<UserRow>(
        'SELECT id, email, display_name FROM users WHERE id = $1 FOR UPDATE',
        [input.userId],
      )
      const foundUser = userResult.rows[0]
      if (!foundUser) throw new AppError(400, 'VERIFICATION_TOKEN_INVALID', 'Verification token is invalid or expired')
      const tokenResult = await client.query<{ id: string }>(
        `SELECT id FROM email_verification_tokens
         WHERE user_id = $1 AND token_hash = $2 FOR UPDATE`,
        [input.userId, hashToken(input.token)],
      )
      const tokenId = tokenResult.rows[0]?.id
      if (!tokenId) throw new AppError(400, 'VERIFICATION_TOKEN_INVALID', 'Verification token is invalid or expired')
      const consumed = await client.query(
        `UPDATE email_verification_tokens SET used_at = now()
         WHERE id = $1 AND used_at IS NULL AND expires_at > now()
         RETURNING id`,
        [tokenId],
      )
      if (consumed.rowCount !== 1) throw new AppError(400, 'VERIFICATION_TOKEN_INVALID', 'Verification token is invalid or expired')
      await client.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1', [input.userId])
      await client.query(
        'UPDATE email_verification_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [input.userId],
      )
      await client.query(
        'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
        [input.userId, hashToken(sessionToken), sessionExpiresAt],
      )
      return foundUser
    })
    setSessionCookie(reply, sessionToken, sessionTtlSeconds, config.COOKIE_SECURE)
    return { user: publicUser(user) }
  })

  app.post('/api/auth/resend-verification', { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } }, async (request, reply) => {
    const input = resendSchema.parse(request.body)
    const email = normalizeEmail(input.email)
    const emailToken = createEmailVerificationToken()
    const pending = await withTransaction(pool, async (client) => {
      const result = await client.query<UserRow & { email_verified_at: Date | null }>(
        'SELECT id, email, display_name, email_verified_at FROM users WHERE lower(email) = lower($1) FOR UPDATE',
        [email],
      )
      const user = result.rows[0]
      if (!user || user.email_verified_at) return null
      await client.query(
        'UPDATE email_verification_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [user.id],
      )
      await insertVerificationToken(client, user.id, emailToken, config.EMAIL_VERIFICATION_TTL_HOURS)
      return user
    })
    if (pending) {
      try {
        await mailer.sendVerificationEmail({
          to: pending.email,
          displayName: pending.display_name,
          verificationUrl: verificationUrl(config, pending.id, emailToken),
        })
      } catch {
        // Resend must not reveal account existence through a different success/error response.
        request.log.warn({ event: 'verification_email_delivery_failed' }, 'Verification email delivery failed')
      }
    }
    return reply.code(202).send({ accepted: true })
  })

  app.post('/api/auth/forgot-password', { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } }, async (request, reply) => {
    const input = resendSchema.parse(request.body)
    const email = normalizeEmail(input.email)
    const resetToken = createPasswordResetToken()
    const pending = await withTransaction(pool, async (client) => {
      const result = await client.query<UserRow>(
        'SELECT id, email, display_name FROM users WHERE lower(email) = lower($1) FOR UPDATE',
        [email],
      )
      const user = result.rows[0]
      if (!user) return null
      await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.id])
      const expiresAt = new Date(Date.now() + config.PASSWORD_RESET_TTL_MINUTES * 60 * 1000)
      await client.query(
        'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
        [user.id, hashToken(resetToken), expiresAt],
      )
      return user
    })
    if (pending) {
      try {
        await mailer.sendPasswordResetEmail({
          to: pending.email,
          displayName: pending.display_name,
          resetUrl: passwordResetUrl(config, pending.id, resetToken),
        })
      } catch {
        request.log.warn({ event: 'password_reset_email_delivery_failed' }, 'Password reset email delivery failed')
      }
    }
    return reply.code(202).send({ accepted: true })
  })

  app.post('/api/auth/reset-password', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request, reply) => {
    const input = resetPasswordSchema.parse(request.body)
    const passwordHash = await hashPassword(input.newPassword)
    await withTransaction(pool, async (client) => {
      const user = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [input.userId])
      if (!user.rows[0]) throw new AppError(400, 'RESET_TOKEN_INVALID', 'Password reset token is invalid or expired')
      const token = await client.query<{ id: string }>(
        'SELECT id FROM password_reset_tokens WHERE user_id = $1 AND token_hash = $2 FOR UPDATE',
        [input.userId, hashToken(input.token)],
      )
      const tokenId = token.rows[0]?.id
      if (!tokenId) throw new AppError(400, 'RESET_TOKEN_INVALID', 'Password reset token is invalid or expired')
      const consumed = await client.query(
        `UPDATE password_reset_tokens SET used_at = now()
         WHERE id = $1 AND used_at IS NULL AND expires_at > now() RETURNING id`,
        [tokenId],
      )
      if (consumed.rowCount !== 1) throw new AppError(400, 'RESET_TOKEN_INVALID', 'Password reset token is invalid or expired')
      await client.query(
        'UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1',
        [input.userId, passwordHash],
      )
      await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [input.userId])
      await client.query('DELETE FROM sessions WHERE user_id = $1', [input.userId])
    })
    clearSessionCookie(reply, config.COOKIE_SECURE)
    return { ok: true }
  })

  app.post('/api/auth/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const input = loginSchema.parse(request.body)
    const email = normalizeEmail(input.email)
    const result = await pool.query<UserRow & { password_hash: string; email_verified_at: Date | null }>(
      `SELECT id, email, display_name, password_hash, email_verified_at
       FROM users WHERE lower(email) = lower($1)`,
      [email],
    )
    const user = result.rows[0]
    const valid = await verifyPasswordOrDummy(input.password, user?.password_hash)
    if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
    if (!user.email_verified_at) throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Email verification is required before login')

    const token = createSessionToken()
    const expiresAt = new Date(Date.now() + sessionTtlSeconds * 1000)
    await pool.query(
      'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
      [user.id, hashToken(token), expiresAt],
    )
    setSessionCookie(reply, token, sessionTtlSeconds, config.COOKIE_SECURE)
    return { user: publicUser(user) }
  })

  app.post('/api/auth/logout', async (request, reply) => {
    const token = readSessionToken(request)
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
    clearSessionCookie(reply, config.COOKIE_SECURE)
    return { ok: true }
  })

  app.get('/api/auth/me', async (request: FastifyRequest) => {
    const user = await requireUser(pool, request)
    return { user }
  })
}
