import test from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { schedulePlansWithRoutes } from '../src/generation/routing.js'
import { validateGeneratedPlans } from '../src/providers/generation.js'
import type { Poi, WalkingRouteProvider } from '../src/providers/types.js'
import { AppError } from '../src/lib/errors.js'
import { loadConfig } from '../src/config.js'
import { GenerationWorker } from '../src/generation/worker.js'

const candidates: Poi[] = [
  { id: 'p1', name: 'One', address: '', city: 'Q', longitude: 118.1, latitude: 25.1, categories: [], source: 'test' },
  { id: 'p2', name: 'Two', address: '', city: 'Q', longitude: 118.2, latitude: 25.2, categories: [], source: 'test' },
  { id: 'p3', name: 'Three', address: '', city: 'Q', longitude: 118.3, latitude: 25.3, categories: [], source: 'test' },
  { id: 'p4', name: 'Four', address: '', city: 'Q', longitude: 118.4, latitude: 25.4, categories: [], source: 'test' },
]

function validated(planCount = 1, overnight = false, activitiesPerPlan = 2) {
  return validateGeneratedPlans({ plans: Array.from({ length: planCount }, (_, planIndex) => ({
    id: `plan-${planIndex}`, name: 'Plan', description: '', days: [{
      dayIndex: 1, theme: '',
      activities: Array.from({ length: activitiesPerPlan }, (_, index) => ({
        poiId: candidates[index]!.id,
        startTime: overnight ? (index === 0 ? '22:00' : '23:00') : (index === 0 ? '10:00' : '10:30'),
        durationMinutes: overnight ? (index === 0 ? 120 : 30) : (index === 0 ? 60 : 30),
      })),
    }],
  })) }, candidates).plans
}

function routeProvider(overrides: Partial<WalkingRouteProvider> = {}) {
  const calls: Array<unknown> = []
  return {
    calls,
    provider: {
      name: 'fake-route',
      walkingRoute: async (input) => {
        calls.push(input)
        return { distanceMeters: 500, durationSeconds: 600, source: 'amap' as const }
      },
      ...overrides,
    } as WalkingRouteProvider,
  }
}

test('walking time deterministically shifts later activities and persists verified route metadata', async () => {
  const fake = routeProvider()
  const [plan] = await schedulePlansWithRoutes(validated(), { provider: fake.provider, allowUnverified: false, concurrency: 2 })
  const activities = plan!.days[0]!.activities
  assert.equal(activities[0]!.time, '10:00')
  assert.equal(activities[0]!.travelFromPrevious.status, 'not_applicable')
  assert.equal(activities[1]!.time, '11:10')
  assert.equal(activities[1]!.durationMinutes, 30)
  assert.deepEqual(activities[1]!.travelFromPrevious, { distanceMeters: 500, durationSeconds: 600, source: 'amap', status: 'verified' })
  assert.equal(activities[1]!.verificationStatus, 'unverified')
  assert.equal(plan!.scheduleAdjusted, true)
  assert.equal(fake.calls.length, 1)
})

test('walking schedules crossing midnight fail with GENERATION_ROUTE_CONFLICT', async () => {
  const fake = routeProvider()
  await assert.rejects(
    schedulePlansWithRoutes(validated(1, true), { provider: fake.provider, allowUnverified: false, concurrency: 2 }),
    (error: unknown) => error instanceof AppError && error.code === 'GENERATION_ROUTE_CONFLICT',
  )
})

test('identical coordinate pairs are cached across plans', async () => {
  const fake = routeProvider()
  const plans = await schedulePlansWithRoutes(validated(3), { provider: fake.provider, allowUnverified: false, concurrency: 3 })
  assert.equal(plans.length, 3)
  assert.equal(fake.calls.length, 1)
})

test('route retrieval is concurrency limited and upstream errors propagate', async () => {
  let active = 0
  let maximum = 0
  let count = 0
  const limited: WalkingRouteProvider = {
    name: 'fake-limited',
    walkingRoute: async () => {
      active += 1
      count += 1
      maximum = Math.max(maximum, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      return { distanceMeters: count, durationSeconds: 60, source: 'amap' }
    },
  }
  const varied = validated(3, false, 4).map((plan, planIndex) => ({
    ...plan,
    days: plan.days.map((day) => ({
      ...day,
      activities: day.activities.map((activity) => ({
        ...activity,
        longitude: activity.longitude + planIndex,
        latitude: activity.latitude + planIndex,
      })),
    })),
  }))
  await schedulePlansWithRoutes(varied, { provider: limited, allowUnverified: false, concurrency: 2 })
  assert.equal(count, 9)
  assert.equal(maximum <= 2 && maximum > 1, true)
  const failure = routeProvider({ walkingRoute: async () => { throw new AppError(502, 'MAP_ROUTE_UPSTREAM', 'Route failed') } })
  await assert.rejects(
    schedulePlansWithRoutes(validated(), { provider: failure.provider, allowUnverified: false, concurrency: 1 }),
    (error: unknown) => error instanceof AppError && error.code === 'MAP_ROUTE_UPSTREAM',
  )
})

test('production cannot enable the unverified route bypass', () => {
  const config = loadConfig({
    NODE_ENV: 'production', DATABASE_URL: 'postgresql://localhost/test', PUBLIC_APP_URL: 'https://travel.example.test',
    SMTP_HOST: 'smtp.example.test', SMTP_USER: 'user', SMTP_PASSWORD: 'password', SMTP_FROM: 'mail@example.test',
  })
  assert.throws(
    () => new GenerationWorker({ pool: {} as Pool, config, allowUnverifiedRoutes: true }),
    /Unverified route bypass is forbidden/,
  )
})
