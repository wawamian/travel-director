import test from 'node:test'
import assert from 'node:assert/strict'
import type { FastifyInstance } from 'fastify'
import { GenerationWorker } from '../src/generation/worker.js'
import { loadConfig } from '../src/config.js'
import { AppError } from '../src/lib/errors.js'
import type { Poi, PoiProvider, TravelModelProvider } from '../src/providers/types.js'
import {
  createPostgresContext,
  createTrip,
  createUserWithSession,
  postgresTestOptions,
  withTestApp,
  type PostgresContext,
} from './integration-support.js'
import { TestMailer } from './mailer-support.js'

const realCandidate: Poi = {
  id: 'real-poi-1', name: 'Verified POI', address: '1 Verified Road', city: 'Quanzhou',
  longitude: 118.1, latitude: 24.9, categories: [], source: 'integration-fake',
}

function validPlans() {
  return { plans: [{ id: 'plan-real', name: 'Real Plan', description: '', days: [{ dayIndex: 1, theme: 'Day', activities: [{ poiId: realCandidate.id, startTime: '10:00', durationMinutes: 60 }] }] }] }
}

function fakeProviders(overrides: { generate?: () => Promise<unknown> } = {}) {
  const calls = { poi: 0, model: 0 }
  const poiProvider: PoiProvider = {
    name: 'integration-fake',
    searchPois: async () => { calls.poi += 1; return [realCandidate] },
  }
  const modelProvider: TravelModelProvider = {
    name: 'integration-fake',
    generateTravelPlan: overrides.generate ?? (async () => { calls.model += 1; return validPlans() }),
  }
  return { calls, poiProvider, modelProvider }
}

function worker(context: PostgresContext, providers: ReturnType<typeof fakeProviders>) {
  return new GenerationWorker({
    pool: context.pool,
    config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_URL: 'postgresql://localhost/test' }),
    poiProvider: providers.poiProvider,
    modelProvider: providers.modelProvider,
    allowUnverifiedRoutes: true,
  })
}

async function queueJob(app: FastifyInstance, cookie: string, tripId: string, key: string, expectedRevision = 1) {
  return app.inject({
    method: 'POST', url: `/api/trips/${tripId}/generate`, headers: { cookie },
    payload: { expectedRevision, destination: 'Quanzhou', keywords: [], idempotencyKey: key },
  })
}

async function readJob(app: FastifyInstance, cookie: string, jobId: string) {
  return app.inject({ method: 'GET', url: `/api/generation-jobs/${jobId}`, headers: { cookie } })
}

test('persistent generation jobs, idempotency, quotas, leases, and worker recovery', postgresTestOptions, async (suite) => {
  const context = await createPostgresContext()
  suite.after(context.cleanup)

  await suite.test('concurrent idempotent retries return one job; worker success is replayable and job reads are authorized', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Job Owner')
      const outsider = await createUserWithSession(app, context.pool, 'Job Outsider')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const key = 'same-key-0000001'
      const [first, second] = await Promise.all([
        queueJob(app, owner.cookie, trip.id, key),
        queueJob(app, owner.cookie, trip.id, key),
      ])
      assert.equal(first.statusCode, 202)
      assert.equal(second.statusCode, 202)
      const jobId = first.json().job.id
      assert.equal(second.json().job.id, jobId)
      const stored = await context.pool.query<{ count: number }>('SELECT count(*)::int AS count FROM generation_jobs WHERE trip_id = $1', [trip.id])
      assert.equal(stored.rows[0]?.count, 1)
      assert.equal((await readJob(app, outsider.cookie, jobId)).statusCode, 404)
      assert.equal((await readJob(app, owner.cookie, jobId)).json().job.status, 'queued')

      const providers = fakeProviders()
      const generationWorker = worker(context, providers)
      assert.equal(await generationWorker.runOne(), true)
      const completed = await readJob(app, owner.cookie, jobId)
      assert.equal(completed.json().job.status, 'succeeded')
      assert.deepEqual(completed.json().job.planIds, ['plan-real'])
      assert.equal(completed.json().job.revision, 2)
      assert.equal(completed.json().job.candidateCount, 1)
      assert.equal(providers.calls.model, 1)
      const tripAfter = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })
      assert.equal(tripAfter.json().trip.revision, 2)
      assert.equal(tripAfter.json().trip.plans.length, 1)
      const replay = await queueJob(app, owner.cookie, trip.id, key)
      assert.equal(replay.json().job.id, jobId)
      assert.equal(replay.json().job.status, 'succeeded')
      assert.equal(await generationWorker.runOne(), false)
      assert.equal(providers.calls.model, 1)
    })
  })

  await suite.test('concurrent user quota and per-trip quota checks are atomic; idempotent replay does not consume quota', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Quota Owner')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const responses = await Promise.all(Array.from({ length: 4 }, (_, index) => queueJob(app, owner.cookie, trip.id, `quota-user-key-${index}`)))
      assert.equal(responses.filter((response) => response.statusCode === 202).length, 1)
      for (const response of responses.filter((candidate) => candidate.statusCode === 429)) {
        assert.equal(response.json().error.code, 'GENERATION_QUOTA_EXCEEDED')
        assert.equal(response.json().error.details.scope, 'user')
      }
      const successful = responses.find((response) => response.statusCode === 202)!
      const replay = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/generate`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, idempotencyKey: successful.json().job.idempotencyKey },
      })
      assert.equal(replay.statusCode, 202)
    }, new TestMailer(), { GENERATION_USER_DAILY_LIMIT: '1', GENERATION_TRIP_HOURLY_LIMIT: '10' })

    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Trip Quota Owner')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const first = await queueJob(app, owner.cookie, trip.id, 'trip-quota-first')
      assert.equal(first.statusCode, 202)
      const second = await queueJob(app, owner.cookie, trip.id, 'trip-quota-second')
      assert.equal(second.statusCode, 429)
      assert.equal(second.json().error.details.scope, 'trip')
    }, new TestMailer(), { GENERATION_USER_DAILY_LIMIT: '10', GENERATION_TRIP_HOURLY_LIMIT: '1' })
  })

  await suite.test('two workers claim a job once and a stale running lease is recovered after restart', async () => {
    await context.pool.query("UPDATE generation_jobs SET status = 'failed', error_code = 'TEST_CLEANUP', completed_at = now() WHERE status = 'queued'")
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Lease Owner')
      const firstTrip = (await createTrip(app, owner.cookie)).json().trip
      const queued = await queueJob(app, owner.cookie, firstTrip.id, 'claim-only-once')
      const providersA = fakeProviders()
      const providersB = fakeProviders()
      const [left, right] = await Promise.all([worker(context, providersA).runOne(), worker(context, providersB).runOne()])
      assert.deepEqual([left, right].sort(), [false, true])
      assert.equal(providersA.calls.model + providersB.calls.model, 1)
      const claimedJob = await readJob(app, owner.cookie, queued.json().job.id)
      assert.equal(claimedJob.json().job.attemptCount, 1)

      const secondTrip = (await createTrip(app, owner.cookie)).json().trip
      const recovering = await queueJob(app, owner.cookie, secondTrip.id, 'recover-stale-job')
      const crashedProviders = fakeProviders()
      const crashed = worker(context, crashedProviders)
      const claimed = await crashed.claimNextJob()
      assert.equal(claimed?.id, recovering.json().job.id)
      assert.equal(crashedProviders.calls.model, 0)
      await context.pool.query('UPDATE generation_jobs SET heartbeat_at = now() - interval \'1 hour\' WHERE id = $1', [claimed!.id])
      const recoveredProviders = fakeProviders()
      assert.equal(await worker(context, recoveredProviders).runOne(), true)
      const recovered = await readJob(app, owner.cookie, claimed!.id)
      assert.equal(recovered.json().job.status, 'succeeded')
      assert.equal(recovered.json().job.attemptCount, 2)
      assert.equal(recoveredProviders.calls.model, 1)
    })
  })

  await suite.test('stale revision and revoked permission fail before upstream calls without changing plans', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Failure Owner')
      const revisionTrip = (await createTrip(app, owner.cookie)).json().trip
      const revisionJob = await queueJob(app, owner.cookie, revisionTrip.id, 'revision-before-worker')
      await app.inject({
        method: 'PATCH', url: `/api/trips/${revisionTrip.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, title: 'Changed before generation' },
      })
      const revisionProviders = fakeProviders()
      await worker(context, revisionProviders).runOne()
      const revisionResult = await readJob(app, owner.cookie, revisionJob.json().job.id)
      assert.equal(revisionResult.json().job.status, 'failed')
      assert.equal(revisionResult.json().job.error.code, 'REVISION_CONFLICT')
      assert.equal(revisionProviders.calls.model, 0)

      const editor = await createUserWithSession(app, context.pool, 'Revoked Editor')
      const permissionTrip = (await createTrip(app, owner.cookie)).json().trip
      await app.inject({
        method: 'POST', url: `/api/trips/${permissionTrip.id}/members`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, email: editor.email, role: 'editor' },
      })
      const permissionJob = await queueJob(app, editor.cookie, permissionTrip.id, 'permission-before-worker', 2)
      await app.inject({
        method: 'DELETE', url: `/api/trips/${permissionTrip.id}/members/${editor.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 2 },
      })
      const permissionProviders = fakeProviders()
      await worker(context, permissionProviders).runOne()
      const permissionResult = await readJob(app, owner.cookie, permissionJob.json().job.id)
      assert.equal(permissionResult.json().job.status, 'failed')
      assert.equal(permissionResult.json().job.error.code, 'FORBIDDEN')
      assert.equal(permissionProviders.calls.model, 0)
    })
  })

  await suite.test('model failure persists a public error and leaves trip revision unchanged', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Model Failure Owner')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const queued = await queueJob(app, owner.cookie, trip.id, 'model-failure-job')
      const providers = fakeProviders({
        generate: async () => { throw new AppError(502, 'MODEL_PROVIDER_INVALID_RESPONSE', 'Invalid model response') },
      })
      await worker(context, providers).runOne()
      const failed = await readJob(app, owner.cookie, queued.json().job.id)
      assert.equal(failed.json().job.status, 'failed')
      assert.equal(failed.json().job.error.code, 'MODEL_PROVIDER_INVALID_RESPONSE')
      const current = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })
      assert.equal(current.json().trip.revision, 1)
      assert.deepEqual(current.json().trip.plans, [])
    })
  })
})
