import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createPostgresContext,
  createTrip,
  createUserWithSession,
  insertInvite,
  postgresTestOptions,
  registerWithInvite,
  sessionCookie,
  temporaryEmail,
  temporaryPassword,
  withTestApp,
} from './integration-support.js'
import { TestMailer } from './mailer-support.js'

test('email verification security workflows on real PostgreSQL', postgresTestOptions, async (suite) => {
  const context = await createPostgresContext()
  suite.after(context.cleanup)

  await suite.test('mail failure is explicit after commit and never creates a session', async () => {
    const mailer = new TestMailer()
    mailer.failNext = true
    await withTestApp(context, async (app) => {
      const inviteCode = await insertInvite(context.pool)
      const email = temporaryEmail('mail-failure')
      const response = await registerWithInvite(app, { email, password: temporaryPassword(), inviteCode })
      assert.equal(response.statusCode, 502)
      assert.equal(response.json().error.code, 'EMAIL_DELIVERY_FAILED')
      assert.equal(response.headers['set-cookie'], undefined)
      const user = await context.pool.query<{ id: string; verified: Date | null }>(
        'SELECT id, email_verified_at AS verified FROM users WHERE email = $1',
        [email],
      )
      assert.equal(user.rows.length, 1)
      assert.equal(user.rows[0]?.verified, null)
      const sessions = await context.pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM sessions WHERE user_id = $1',
        [user.rows[0]!.id],
      )
      assert.equal(sessions.rows[0]?.count, 0)

      const resend = await app.inject({ method: 'POST', url: '/api/auth/resend-verification', payload: { email } })
      assert.equal(resend.statusCode, 202)
      assert.deepEqual(resend.json(), { accepted: true })
      const { token } = mailer.tokenFor(email)
      const verified = await app.inject({
        method: 'POST', url: '/api/auth/verify-email', payload: { userId: user.rows[0]!.id, token },
      })
      assert.equal(verified.statusCode, 200)
      assert.ok(sessionCookie(verified))
    }, mailer)
  })

  await suite.test('wrong, expired, resent, and reused tokens are handled atomically without account enumeration', async () => {
    const mailer = new TestMailer()
    await withTestApp(context, async (app) => {
      const inviteCode = await insertInvite(context.pool)
      const email = temporaryEmail('token-cases')
      const password = temporaryPassword()
      const registered = await registerWithInvite(app, { email, password, inviteCode })
      assert.equal(registered.statusCode, 202)
      const user = await context.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
      const userId = user.rows[0]!.id
      const original = mailer.tokenFor(email)
      const storedToken = await context.pool.query<{ hash: string }>(
        'SELECT token_hash AS hash FROM email_verification_tokens WHERE user_id = $1',
        [userId],
      )
      assert.equal(storedToken.rows[0]?.hash.length, 64)
      assert.notEqual(storedToken.rows[0]?.hash, original.token)

      const wrong = await app.inject({
        method: 'POST', url: '/api/auth/verify-email', payload: { userId, token: 'wrong-token-value-that-is-long-enough' },
      })
      assert.equal(wrong.statusCode, 400)
      assert.equal(wrong.json().error.code, 'VERIFICATION_TOKEN_INVALID')
      assert.equal(wrong.headers['set-cookie'], undefined)
      await context.pool.query(
        'UPDATE email_verification_tokens SET expires_at = now() - interval \'1 minute\' WHERE user_id = $1',
        [userId],
      )
      const expired = await app.inject({
        method: 'POST', url: '/api/auth/verify-email', payload: { userId, token: original.token },
      })
      assert.equal(expired.statusCode, 400)
      assert.equal(expired.headers['set-cookie'], undefined)

      const resent = await app.inject({ method: 'POST', url: '/api/auth/resend-verification', payload: { email } })
      assert.equal(resent.statusCode, 202)
      const replacement = mailer.tokenFor(email)
      assert.notEqual(replacement.token, original.token)
      const verified = await app.inject({
        method: 'POST', url: '/api/auth/verify-email', payload: { userId, token: replacement.token },
      })
      assert.equal(verified.statusCode, 200)
      const reused = await app.inject({
        method: 'POST', url: '/api/auth/verify-email', payload: { userId, token: replacement.token },
      })
      assert.equal(reused.statusCode, 400)
      assert.equal(reused.headers['set-cookie'], undefined)

      const messageCount = mailer.messages.length
      const verifiedResend = await app.inject({ method: 'POST', url: '/api/auth/resend-verification', payload: { email } })
      const unknownResend = await app.inject({ method: 'POST', url: '/api/auth/resend-verification', payload: { email: temporaryEmail('unknown') } })
      assert.deepEqual(verifiedResend.json(), unknownResend.json())
      assert.equal(verifiedResend.statusCode, unknownResend.statusCode)
      assert.equal(mailer.messages.length, messageCount)
    }, mailer)
  })

  await suite.test('unverified accounts cannot be invited until verification succeeds', async () => {
    const mailer = new TestMailer()
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Verified Owner')
      const inviteCode = await insertInvite(context.pool)
      const email = temporaryEmail('pending-member')
      await registerWithInvite(app, { email, password: temporaryPassword(), inviteCode })
      const created = await createTrip(app, owner.cookie)
      const trip = created.json().trip
      const invite = async (expectedRevision: number) => app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision, email, role: 'viewer' },
      })
      const rejected = await invite(1)
      assert.equal(rejected.statusCode, 400)
      assert.equal(rejected.json().error.code, 'MEMBER_EMAIL_NOT_VERIFIED')

      const pending = await context.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
      const { token } = mailer.tokenFor(email)
      const verified = await app.inject({
        method: 'POST', url: '/api/auth/verify-email', payload: { userId: pending.rows[0]!.id, token },
      })
      assert.equal(verified.statusCode, 200)
      const accepted = await invite(1)
      assert.equal(accepted.statusCode, 201)
      assert.equal(accepted.json().revision, 2)
    }, mailer)
  })
})
