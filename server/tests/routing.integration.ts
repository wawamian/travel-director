import test from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { GenerationWorker } from '../src/generation/worker.js'
import { loadConfig } from '../src/config.js'
import { AppError } from '../src/lib/errors.js'
import type { Poi, PoiProvider, TravelModelProvider, WalkingRouteProvider } from '../src/providers/types.js'
import {
  createPostgresContext,
  createTrip,
  createUserWithSession,
  postgresTestOptions,
  withTestApp,
} from './integration-support.js'

const pois: Poi[] = [
  { id: 'route-p1', name: 'Route One', address: '', city: 'Q', longitude: 118.1, latitude: 25.1, categories: [], source: 'fake' },
  { id: 'route-p2', name: 'Route Two', address: '', city: 'Q', longitude: 118.2, latitude: 25.2, categories: [], source: 'fake' },
]

function model(overnight = false): TravelModelProvider {
  return {
    name: 'fake-model',
    generateTravelPlan: async () => ({ plans: [{ id: 'route-plan', name: 'Routed', description: '', days: [{
      dayIndex: 1, theme: '', activities: [
        { poiId: pois[0]!.id, startTime: overnight ? '22:00' : '10:00', durationMinutes: overnight ? 120 : 60 },
        { poiId: pois[1]!.id, startTime: overnight ? '23:00' : '10:30', durationMinutes: 30 },
      ],
    }] }] }),
  }
}

function setupWorker(pool: Pool, routeProvider: WalkingRouteProvider, overnight = false) {
  const poiProvider: PoiProvider = { name: 'fake-poi', searchPois: async () => pois }
  return new GenerationWorker({
    pool,
    config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://localhost/test' }),
    poiProvider, modelProvider: model(overnight), routeProvider,
  })
}

test('route-aware worker persistence, route conflicts, and trip confirmation on real PostgreSQL', postgresTestOptions, async (suite) => {
  const context = await createPostgresContext()
  suite.after(context.cleanup)

  await suite.test('verified routes adjust schedules, persist through plan selection, and gate confirmation', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Route Owner')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const queued = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/generate`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, destination: 'Quanzhou', idempotencyKey: 'verified-route-save' },
      })
      const routeProvider: WalkingRouteProvider = {
        name: 'fake-route', walkingRoute: async () => ({ distanceMeters: 500, durationSeconds: 600, source: 'amap' }),
      }
      await setupWorker(context.pool, routeProvider).runOne()
      const job = await app.inject({ method: 'GET', url: `/api/generation-jobs/${queued.json().job.id}`, headers: { cookie: owner.cookie } })
      assert.equal(job.json().job.status, 'succeeded')
      let tripState = (await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })).json().trip
      const generatedActivity = tripState.plans[0].days[0].activities[1]
      assert.equal(generatedActivity.time, '11:10')
      assert.equal(generatedActivity.travelFromPrevious.status, 'verified')
      assert.equal(generatedActivity.verificationStatus, 'unverified')
      assert.equal(tripState.plans[0].scheduleAdjusted, true)
      const selected = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/plan-selection`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 2, planId: 'route-plan' },
      })
      assert.equal(selected.statusCode, 200)
      assert.equal(selected.json().trip.days[0].activities[1].travelFromPrevious.status, 'verified')
      const incomplete = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 3, status: 'confirmed' },
      })
      assert.equal(incomplete.statusCode, 409)
      assert.equal(incomplete.json().error.code, 'TRIP_VERIFICATION_INCOMPLETE')
      assert.equal(incomplete.json().error.details.missingActivityVerifications, 2)
      assert.equal(incomplete.json().error.details.missingRouteVerifications, 0)
      const verifiedDays = selected.json().trip.days.map((day: any) => ({
        ...day, activities: day.activities.map((activity: any) => ({ ...activity, verificationStatus: 'verified' })),
      }))
      const confirmed = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 3, days: verifiedDays, status: 'confirmed' },
      })
      assert.equal(confirmed.statusCode, 200)
      assert.equal(confirmed.json().trip.status, 'confirmed')
      const modified = await app.inject({
        method: 'PATCH', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 4, days: verifiedDays },
      })
      assert.equal(modified.statusCode, 200)
      assert.equal(modified.json().trip.status, 'planning')
      tripState = modified.json().trip
      assert.equal(tripState.days[0].activities[1].travelFromPrevious.status, 'verified')
    })
  })

  await suite.test('midnight route conflicts fail the job without saving plans', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Route Conflict Owner')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const queued = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/generate`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, destination: 'Quanzhou', idempotencyKey: 'route-midnight-conflict' },
      })
      const routeProvider: WalkingRouteProvider = {
        name: 'fake-route', walkingRoute: async () => ({ distanceMeters: 500, durationSeconds: 600, source: 'amap' }),
      }
      await setupWorker(context.pool, routeProvider, true).runOne()
      const job = await app.inject({ method: 'GET', url: `/api/generation-jobs/${queued.json().job.id}`, headers: { cookie: owner.cookie } })
      assert.equal(job.json().job.status, 'failed')
      assert.equal(job.json().job.error.code, 'GENERATION_ROUTE_CONFLICT')
      const current = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })
      assert.equal(current.json().trip.revision, 1)
      assert.deepEqual(current.json().trip.plans, [])
    })
  })

  await suite.test('route upstream errors fail without modifying trip state', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Route Error Owner')
      const trip = (await createTrip(app, owner.cookie)).json().trip
      const queued = await app.inject({
        method: 'POST', url: `/api/trips/${trip.id}/generate`, headers: { cookie: owner.cookie },
        payload: { expectedRevision: 1, destination: 'Quanzhou', idempotencyKey: 'route-upstream-error' },
      })
      const routeProvider: WalkingRouteProvider = {
        name: 'fake-route', walkingRoute: async () => { throw new AppError(502, 'MAP_ROUTE_UPSTREAM', 'Route failed') },
      }
      await setupWorker(context.pool, routeProvider).runOne()
      const job = await app.inject({ method: 'GET', url: `/api/generation-jobs/${queued.json().job.id}`, headers: { cookie: owner.cookie } })
      assert.equal(job.json().job.error.code, 'MAP_ROUTE_UPSTREAM')
      const current = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}`, headers: { cookie: owner.cookie } })
      assert.equal(current.json().trip.revision, 1)
      assert.deepEqual(current.json().trip.plans, [])
    })
  })
})
