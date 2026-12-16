import test from 'node:test'
import assert from 'node:assert/strict'
import { hashInviteCode } from '../src/lib/crypto.js'
import { TestMailer } from './mailer-support.js'
import {
  createPostgresContext,
  createTrip,
  createUserWithSession,
  dayWithActivity,
  insertInvite,
  postgresTestOptions,
  registerWithInvite,
  sessionCookie,
  temporaryEmail,
  temporaryPassword,
  withTestApp,
} from './integration-support.js'

interface TripBody {
  trip: {
    id: string
    title: string
    revision: number
    days: Array<{ activities: Array<{ id: string }> }>
  }
}

interface EventBody {
  events: Array<{ id: string; type: string; revision: number }>
  latestRevision: number
}

test('real PostgreSQL migrations, HTTP workflows, concurrency, and cleanup', postgresTestOptions, async (suite) => {
  const context = await createPostgresContext()
  suite.after(context.cleanup)

  await suite.test('compiled migrations create isolated tables and ready checks the same schema', async () => {
    const current = await context.pool.query<{ schema: string }>('SELECT current_schema() AS schema')
    assert.equal(current.rows[0]?.schema, context.schema)
    const tables = await context.pool.query<{ name: string }>(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = $1',
      [context.schema],
    )
    const tableNames = new Set(tables.rows.map((row) => row.name))
    for (const name of ['schema_migrations', 'users', 'sessions', 'invite_codes', 'trips', 'trip_members', 'trip_events', 'trip_votes', 'email_verification_tokens', 'generation_jobs', 'password_reset_tokens', 'trip_progress']) {
      assert.ok(tableNames.has(name), `Expected isolated table ${name}`)
    }
    const migrations = await context.pool.query<{ name: string }>('SELECT name FROM schema_migrations')
    assert.deepEqual(migrations.rows.map((row) => row.name), ['001_initial.sql', '002_email_verification.sql', '003_generation_jobs.sql', '004_account_lifecycle.sql'])

    await withTestApp(context, async (app) => {
      const health = await app.inject({ method: 'GET', url: '/api/health' })
      assert.equal(health.statusCode, 200)
      const ready = await app.inject({ method: 'GET', url: '/api/ready' })
      assert.equal(ready.statusCode, 200)
      assert.deepEqual(ready.json(), { status: 'ready' })
    })
  })

  await suite.test('invite expiry and usage limits are enforced; verified login, me, and logout use real sessions', async () => {
    const mailer = new TestMailer()
    await withTestApp(context, async (app) => {
      const expiredCode = await insertInvite(context.pool, { expiresAt: new Date(Date.now() - 60_000) })
      const expired = await registerWithInvite(app, {
        email: temporaryEmail('expired'), password: temporaryPassword(), inviteCode: expiredCode,
      })
      assert.equal(expired.statusCode, 400)
      assert.equal(expired.json().error.code, 'INVITE_INVALID')

      const inviteCode = await insertInvite(context.pool, { maxUses: 1 })
      const email = temporaryEmail('registration')
      const password = temporaryPassword()
      const registered = await registerWithInvite(app, { email, password, inviteCode, displayName: 'Integration Owner' })
      assert.equal(registered.statusCode, 202)
      assert.deepEqual(registered.json(), { verificationRequired: true, email })
      assert.equal(registered.headers['set-cookie'], undefined)
      const pendingLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(pendingLogin.statusCode, 403)
      assert.equal(pendingLogin.json().error.code, 'EMAIL_NOT_VERIFIED')
      const pendingUser = await context.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
      const userId = pendingUser.rows[0]!.id
      const { token } = mailer.tokenFor(email)
      const verified = await app.inject({ method: 'POST', url: '/api/auth/verify-email', payload: { userId, token } })
      assert.equal(verified.statusCode, 200)
      assert.equal(verified.json().user.email, email)
      assert.equal(verified.json().user.displayName, 'Integration Owner')
      const cookie = sessionCookie(verified)

      const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })
      assert.equal(me.statusCode, 200)
      assert.equal(me.json().user.email, email)

      const reused = await registerWithInvite(app, {
        email: temporaryEmail('reuse'), password: temporaryPassword(), inviteCode,
      })
      assert.equal(reused.statusCode, 400)
      assert.equal(reused.json().error.code, 'INVITE_INVALID')

      const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } })
      assert.equal(logout.statusCode, 200)
      assert.deepEqual(logout.json(), { ok: true })
      const staleMe = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })
      assert.equal(staleMe.statusCode, 401)

      const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(login.statusCode, 200)
      const newCookie = sessionCookie(login)
      const loggedInMe = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: newCookie } })
      assert.equal(loggedInMe.statusCode, 200)
      assert.equal(loggedInMe.json().user.email, email)
    }, mailer)
  })

  await suite.test('two concurrent registrations can consume a one-use invite at most once', async () => {
    await withTestApp(context, async (app) => {
      const inviteCode = await insertInvite(context.pool, { maxUses: 1 })
      const firstEmail = temporaryEmail('race-a')
      const secondEmail = temporaryEmail('race-b')
      const [first, second] = await Promise.all([
        registerWithInvite(app, { email: firstEmail, password: temporaryPassword(), inviteCode }),
        registerWithInvite(app, { email: secondEmail, password: temporaryPassword(), inviteCode }),
      ])
      const responses = [first, second]
      assert.equal(responses.filter((response) => response.statusCode === 202).length, 1)
      const rejected = responses.find((response) => response.statusCode === 400)
      assert.ok(rejected, 'Expected exactly one rejected registration')
      assert.equal(rejected.json().error.code, 'INVITE_INVALID')

      const users = await context.pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM users WHERE lower(email) = lower($1) OR lower(email) = lower($2)',
        [firstEmail, secondEmail],
      )
      assert.equal(users.rows[0]?.count, 1)
      const invite = await context.pool.query<{ used_count: number }>(
        'SELECT used_count FROM invite_codes WHERE code_hash = $1',
        [hashInviteCode(inviteCode)],
      )
      assert.equal(invite.rows[0]?.used_count, 1)
    })
  })

  await suite.test('trip create/read works for the owner and non-members cannot read or write', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Trip Owner')
      const outsider = await createUserWithSession(app, context.pool, 'Outsider')
      const created = await createTrip(app, owner.cookie)
      assert.equal(created.statusCode, 201)
      const { trip } = created.json() as TripBody
      assert.equal(trip.revision, 1)

      const ownerRead = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })
      assert.equal(ownerRead.statusCode, 200)
      assert.equal(ownerRead.json().trip.id, trip.id)
      const ownerList = await app.inject({ method: 'GET', url: '/api/trips', headers: { cookie: owner.cookie } })
      assert.equal(ownerList.statusCode, 200)
      assert.ok(ownerList.json().trips.some((candidate: { id: string }) => candidate.id === trip.id))

      // Current production behavior intentionally hides trip existence from non-members.
      const outsiderRead = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: outsider.cookie } })
      assert.equal(outsiderRead.statusCode, 404)
      const outsiderWrite = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: outsider.cookie },
        payload: { expectedRevision: 1, title: 'Unauthorized change' },
      })
      assert.equal(outsiderWrite.statusCode, 404)
    })
  })

  await suite.test('two concurrent updates with one expectedRevision yield one success and one 409', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Revision Owner')
      const created = await createTrip(app, owner.cookie)
      const { trip } = created.json() as TripBody
      const [left, right] = await Promise.all([
        app.inject({
          method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie },
          payload: { expectedRevision: 1, title: 'Concurrent title A' },
        }),
        app.inject({
          method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie },
          payload: { expectedRevision: 1, title: 'Concurrent title B' },
        }),
      ])
      const responses = [left, right]
      assert.equal(responses.filter((response) => response.statusCode === 200).length, 1)
      const conflict = responses.find((response) => response.statusCode === 409)
      assert.ok(conflict, 'Expected one revision conflict')
      assert.equal(conflict.json().error.code, 'REVISION_CONFLICT')

      const current = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })
      assert.equal(current.json().trip.revision, 2)
      assert.ok(['Concurrent title A', 'Concurrent title B'].includes(current.json().trip.title))
    })
  })

  await suite.test('member invite, viewer downgrade, removal, and forbidden writes update permissions transactionally', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Membership Owner')
      const member = await createUserWithSession(app, context.pool, 'Membership Editor')
      const created = await createTrip(app, owner.cookie)
      const { trip } = created.json() as TripBody

      const invited = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, email: member.email, role: 'editor' },
      })
      assert.equal(invited.statusCode, 201)
      assert.equal(invited.json().revision, 2)

      const editorWrite = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: member.cookie },
        payload: { expectedRevision: 2, title: 'Editor was here' },
      })
      assert.equal(editorWrite.statusCode, 200)
      assert.equal(editorWrite.json().trip.revision, 3)

      const downgraded = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}/members/${member.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 3, role: 'viewer' },
      })
      assert.equal(downgraded.statusCode, 200)
      assert.equal(downgraded.json().revision, 4)

      const viewerWrite = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: member.cookie },
        payload: { expectedRevision: 4, title: 'Viewer must not write' },
      })
      assert.equal(viewerWrite.statusCode, 403)
      assert.equal(viewerWrite.json().error.code, 'FORBIDDEN')

      const removed = await app.inject({
        method: 'DELETE', url: `/api/trips/${trip.id}/members/${member.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 4 },
      })
      assert.equal(removed.statusCode, 200)
      assert.equal(removed.json().revision, 5)

      const removedWrite = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: member.cookie },
        payload: { expectedRevision: 5, title: 'Removed member must not write' },
      })
      assert.equal(removedWrite.statusCode, 404)
    })
  })

  await suite.test('votes are persisted and event polling is incremental with revisions', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Vote Owner')
      const voter = await createUserWithSession(app, context.pool, 'Vote Member')
      const created = await createTrip(app, owner.cookie, dayWithActivity())
      const { trip } = created.json() as TripBody
      const activityId = trip.days[0]?.activities[0]?.id
      assert.ok(activityId, 'Expected an activity in the created trip')

      const invited = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, email: voter.email, role: 'voter' },
      })
      assert.equal(invited.statusCode, 201)

      const voterVote = await app.inject({
        method: 'PUT', url: `/api/trips/${trip.id}/votes`, headers: { cookie: voter.cookie },
        payload: { expectedRevision: 2, activityId, value: 'like' },
      })
      assert.equal(voterVote.statusCode, 200)
      assert.equal(voterVote.json().revision, 3)

      const ownerVote = await app.inject({
        method: 'PUT', url: `/api/trips/${trip.id}/votes`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 3, activityId, value: 'must' },
      })
      assert.equal(ownerVote.statusCode, 200)
      assert.equal(ownerVote.json().revision, 4)

      const votes = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/votes`, headers: { cookie: voter.cookie } })
      assert.equal(votes.statusCode, 200)
      assert.equal(votes.json().votes.length, 2)
      assert.ok(votes.json().votes.some((vote: { value: string }) => vote.value === 'must'))

      const events = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/events?afterId=0`, headers: { cookie: owner.cookie } })
      assert.equal(events.statusCode, 200)
      const eventBody = events.json() as EventBody
      assert.equal(eventBody.latestRevision, 4)
      assert.ok(eventBody.events.some((event) => event.type === 'trip.created'))
      assert.ok(eventBody.events.some((event) => event.type === 'member.added'))
      assert.equal(eventBody.events.filter((event) => event.type === 'vote.cast').length, 2)
      const lastEventId = Math.max(...eventBody.events.map((event) => Number(event.id)))

      const incremental = await app.inject({
        method: 'GET', url: `/api/trips/${trip.id}/events?afterId=${lastEventId}`, headers: { cookie: owner.cookie },
      })
      assert.equal(incremental.statusCode, 200)
      const incrementalBody = incremental.json() as EventBody
      assert.deepEqual(incrementalBody.events, [])
      assert.equal(incrementalBody.latestRevision, 4)
    })
  })
})
