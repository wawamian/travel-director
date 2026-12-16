import test from 'node:test'
import assert from 'node:assert/strict'
import { GenerationWorker } from '../src/generation/worker.js'
import { loadConfig } from '../src/config.js'
import { temporaryPassword } from './integration-support.js'
import type { PoiProvider, TravelModelProvider } from '../src/providers/types.js'
import {
  createPostgresContext,
  createTrip,
  createUserWithSession,
  dayWithActivity,
  postgresTestOptions,
  temporaryEmail,
  withTestApp,
} from './integration-support.js'
import { TestMailer } from './mailer-support.js'

test('account lifecycle, exports, progress, and deletion isolation on real PostgreSQL', postgresTestOptions, async (suite) => {
  const context = await createPostgresContext()
  suite.after(context.cleanup)

  await suite.test('forgot password is non-enumerating; reset revokes sessions and expired/reused tokens fail', async () => {
    const mailer = new TestMailer()
    await withTestApp(context, async (app) => {
      const user = await createUserWithSession(app, context.pool, 'Reset User')
      const unknown = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: temporaryEmail('unknown-reset') } })
      const known = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: user.email } })
      assert.equal(unknown.statusCode, known.statusCode)
      assert.deepEqual(unknown.json(), known.json())
      const { token, message } = mailer.resetTokenFor(user.email)
      assert.equal(new URL(message.resetUrl).search, '')
      const stored = await context.pool.query<{ hash: string }>(
        'SELECT token_hash AS hash FROM password_reset_tokens WHERE user_id = $1',
        [user.id],
      )
      assert.notEqual(stored.rows[0]?.hash, token)
      const newPassword = temporaryPassword()
      const reset = await app.inject({
        method: 'POST', url: '/api/auth/reset-password', payload: { userId: user.id, token, newPassword },
      })
      assert.equal(reset.statusCode, 200)
      assert.deepEqual(reset.json(), { ok: true })
      const oldSession = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: user.cookie } })
      assert.equal(oldSession.statusCode, 401)
      assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: user.email, password: user.password } })).statusCode, 401)
      assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: user.email, password: newPassword } })).statusCode, 200)
      const reused = await app.inject({
        method: 'POST', url: '/api/auth/reset-password', payload: { userId: user.id, token, newPassword: temporaryPassword() },
      })
      assert.equal(reused.statusCode, 400)
      assert.equal(reused.json().error.code, 'RESET_TOKEN_INVALID')

      await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: user.email } })
      const expired = mailer.resetTokenFor(user.email).token
      await context.pool.query('UPDATE password_reset_tokens SET expires_at = now() - interval \'1 minute\' WHERE user_id = $1 AND used_at IS NULL', [user.id])
      const expiredReset = await app.inject({
        method: 'POST', url: '/api/auth/reset-password', payload: { userId: user.id, token: expired, newPassword: temporaryPassword() },
      })
      assert.equal(expiredReset.statusCode, 400)
      const sessions = await context.pool.query('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [user.id])
      assert.ok(sessions.rows[0]!.count <= 1)
    }, mailer)
  })

  await suite.test('personal progress is isolated and exports exclude credentials and other member emails', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Export Owner')
      const viewer = await createUserWithSession(app, context.pool, 'Export Viewer')
      const outsider = await createUserWithSession(app, context.pool, 'Export Outsider')
      const created = await createTrip(app, owner.cookie, dayWithActivity())
      const trip = created.json().trip
      const activityId = trip.days[0].activities[0].id
      await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, email: viewer.email, role: 'viewer' },
      })
      const completed = await app.inject({
        method: 'PUT', url: `/api/trips/${trip.id}/progress`, headers: { cookie: viewer.cookie },
        payload: { activityId, completed: true },
      })
      assert.equal(completed.statusCode, 200)
      const ownerProgress = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/progress`, headers: { cookie: owner.cookie } })
      const viewerProgress = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/progress`, headers: { cookie: viewer.cookie } })
      assert.deepEqual(ownerProgress.json().progress, [])
      assert.equal(viewerProgress.json().progress.length, 1)
      assert.equal((await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: viewer.cookie } })).json().trip.revision, 2)
      assert.equal((await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/progress`, headers: { cookie: outsider.cookie } })).statusCode, 404)
      assert.equal((await app.inject({
        method: 'PUT', url: `/api/trips/${trip.id}/progress`, headers: { cookie: viewer.cookie },
        payload: { activityId: 'missing-activity', completed: true },
      })).statusCode, 404)

      const tripExport = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/export`, headers: { cookie: viewer.cookie } })
      assert.equal(tripExport.statusCode, 200)
      assert.equal(tripExport.json().meta.aiAssisted, true)
      assert.equal(tripExport.json().progress.length, 1)
      assert.ok(tripExport.json().members.every((member: Record<string, unknown>) => !('email' in member)))
      const tripText = JSON.stringify(tripExport.json())
      assert.equal(tripText.includes(owner.email), false)
      assert.equal(tripText.includes(viewer.email), false)
      for (const forbidden of ['password_hash', 'token_hash', 'invite_codes', 'sessions']) assert.equal(tripText.includes(forbidden), false)
      const accountExport = await app.inject({ method: 'GET', url: '/api/account/export', headers: { cookie: viewer.cookie } })
      assert.equal(accountExport.json().account.email, viewer.email)
      assert.ok(accountExport.json().trips.some((candidate: { id: string }) => candidate.id === trip.id))
      assert.equal(accountExport.json().progress.length, 1)
      assert.equal(JSON.stringify(accountExport.json()).includes(owner.email), false)

      await app.inject({
        method: 'PUT', url: `/api/trips/${trip.id}/progress`, headers: { cookie: viewer.cookie },
        payload: { activityId, completed: false },
      })
      assert.equal((await app.inject({ method: 'GET', url: `/api/trips/${trip.id}/progress`, headers: { cookie: viewer.cookie } })).json().progress.length, 0)
    })
  })

  await suite.test('only owner can hard-delete a trip and a returning worker cannot resurrect it', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Delete Owner')
      const editor = await createUserWithSession(app, context.pool, 'Delete Editor')
      const trip = (await createTrip(app, owner.cookie, dayWithActivity())).json().trip
      await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, email: editor.email, role: 'editor' },
      })
      const queued = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/generate`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 2, destination: 'Quanzhou', idempotencyKey: 'delete-running-worker' },
      })
      const jobId = queued.json().job.id
      const activityId = trip.days[0].activities[0].id
      await context.pool.query('INSERT INTO trip_votes (trip_id, activity_id, user_id, value) VALUES ($1, $2, $3, \'like\')', [trip.id, activityId, owner.id])
      await context.pool.query('INSERT INTO trip_progress (trip_id, user_id, activity_id) VALUES ($1, $2, $3)', [trip.id, owner.id, activityId])
      assert.equal((await app.inject({
        method: 'DELETE', url: `/api/trips/${trip.id}`, headers: { cookie: editor.cookie },
        payload: { expectedRevision: 2, confirmation: 'DELETE' },
      })).statusCode, 403)

      let signalStarted!: () => void
      const started = new Promise<void>((resolve) => { signalStarted = resolve })
      let release!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      const poiProvider: PoiProvider = {
        name: 'fake', searchPois: async () => [{ id: 'delete-poi', name: 'Delete POI', address: '', city: 'Quanzhou', longitude: 118, latitude: 25, categories: [], source: 'fake' }],
      }
      const modelProvider: TravelModelProvider = {
        name: 'fake', generateTravelPlan: async () => {
          signalStarted()
          await gate
          return { plans: [{ id: 'should-not-return', name: 'No resurrection', description: '', days: [{ dayIndex: 1, theme: '', activities: [{ poiId: 'delete-poi', startTime: '10:00', durationMinutes: 60 }] }] }] }
        },
      }
      const generationWorker = new GenerationWorker({
        pool: context.pool,
        config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://localhost/test' }),
        poiProvider, modelProvider,
        allowUnverifiedRoutes: true,
      })
      const running = generationWorker.runOne()
      await started
      const deleted = await app.inject({
        method: 'DELETE', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 2, confirmation: 'DELETE' },
      })
      assert.equal(deleted.statusCode, 200)
      assert.deepEqual(deleted.json(), { deleted: true })
      release()
      await running
      for (const table of ['trips', 'trip_members', 'trip_events', 'generation_jobs', 'trip_progress', 'trip_votes']) {
        const column = table === 'generation_jobs' || table === 'trips' ? 'id' : 'trip_id'
        const result = await context.pool.query(`SELECT count(*)::int AS count FROM ${table} WHERE ${column} = $1`, [table === 'generation_jobs' ? jobId : trip.id])
        assert.equal(result.rows[0]!.count, 0, `${table} should be deleted`)
      }
      assert.equal(await generationWorker.runOne(), false)
    })
  })

  await suite.test('account deletion removes owned trips, memberships, jobs, sessions and personal data without reviving other trips', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Account Delete Owner')
      const collaborator = await createUserWithSession(app, context.pool, 'Remaining Collaborator')
      const ownedTrip = (await createTrip(app, owner.cookie)).json().trip
      await app.inject({
        method: 'POST', url: `/api/trips/${ownedTrip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, email: collaborator.email, role: 'viewer' },
      })
      const otherTrip = (await createTrip(app, collaborator.cookie, dayWithActivity())).json().trip
      await app.inject({
        method: 'POST', url: `/api/trips/${otherTrip.id}/members`, headers: { cookie: collaborator.cookie },
        payload: { expectedRevision: 1, email: owner.email, role: 'editor' },
      })
      const queued = await app.inject({
        method: 'POST', url: `/api/trips/${otherTrip.id}/generate`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 2, destination: 'Quanzhou', idempotencyKey: 'account-delete-worker' },
      })
      assert.equal(queued.statusCode, 202)
      const otherActivityId = otherTrip.days[0].activities[0].id
      await context.pool.query('INSERT INTO trip_votes (trip_id, activity_id, user_id, value) VALUES ($1, $2, $3, \'must\')', [otherTrip.id, otherActivityId, owner.id])
      await context.pool.query('INSERT INTO trip_progress (trip_id, user_id, activity_id) VALUES ($1, $2, $3)', [otherTrip.id, owner.id, otherActivityId])
      assert.equal((await app.inject({
        method: 'DELETE', url: '/api/account', headers: { cookie: owner.cookie },
        payload: { currentPassword: 'wrong-password', confirmation: 'DELETE ACCOUNT' },
      })).statusCode, 401)
      const deleted = await app.inject({
        method: 'DELETE', url: '/api/account', headers: { cookie: owner.cookie },
        payload: { currentPassword: owner.password, confirmation: 'DELETE ACCOUNT' },
      })
      assert.equal(deleted.statusCode, 200)
      assert.deepEqual(deleted.json(), { deleted: true })
      assert.equal((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: owner.cookie } })).statusCode, 401)
      assert.equal((await app.inject({ method: 'GET', url: `/api/trips/${ownedTrip.id}`, headers: { cookie: collaborator.cookie } })).statusCode, 404)
      assert.equal((await app.inject({ method: 'GET', url: `/api/trips/${otherTrip.id}`, headers: { cookie: collaborator.cookie } })).statusCode, 200)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM users WHERE id = $1', [owner.id])).rows[0]!.count, 0)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM trips WHERE id = $1', [ownedTrip.id])).rows[0]!.count, 0)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM trip_members WHERE trip_id = $1 AND user_id = $2', [otherTrip.id, owner.id])).rows[0]!.count, 0)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM generation_jobs WHERE id = $1', [queued.json().job.id])).rows[0]!.count, 0)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [owner.id])).rows[0]!.count, 0)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM trip_votes WHERE user_id = $1', [owner.id])).rows[0]!.count, 0)
      assert.equal((await context.pool.query('SELECT count(*)::int AS count FROM trip_progress WHERE user_id = $1', [owner.id])).rows[0]!.count, 0)
      assert.equal((await app.inject({ method: 'GET', url: `/api/trips/${otherTrip.id}`, headers: { cookie: collaborator.cookie } })).json().trip.revision, 2)
    })
  })
})
