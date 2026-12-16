import test from 'node:test'
import assert from 'node:assert/strict'
import { AmapWalkingRouteProvider } from '../src/providers/amap-walking.js'
import { AppError } from '../src/lib/errors.js'

test('AMap walking provider validates real response shape and returns deterministic route metrics', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({
    status: '1', route: { paths: [{ distance: '500', duration: '600' }, { distance: '400', duration: '700' }] },
  }), { status: 200 })
  try {
    const provider = new AmapWalkingRouteProvider('not-a-real-key', 'http://localhost:9999', 1000)
    const route = await provider.walkingRoute({
      origin: { longitude: 118.1, latitude: 25.1 }, destination: { longitude: 118.2, latitude: 25.2 },
    })
    assert.deepEqual(route, { distanceMeters: 500, durationSeconds: 600, source: 'amap' })
  } finally {
    globalThis.fetch = original
  }
})

test('AMap walking provider rejects malformed envelopes and unusable paths with MAP_ROUTE errors', async () => {
  const original = globalThis.fetch
  const provider = new AmapWalkingRouteProvider('not-a-real-key', 'http://localhost:9999', 1000)
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ status: '1' }), { status: 200 })
    await assert.rejects(
      provider.walkingRoute({ origin: { longitude: 1, latitude: 1 }, destination: { longitude: 2, latitude: 2 } }),
      (error: unknown) => error instanceof AppError && error.code === 'MAP_ROUTE_INVALID_RESPONSE',
    )
    globalThis.fetch = async () => new Response(JSON.stringify({ status: '1', route: { paths: [] } }), { status: 200 })
    await assert.rejects(
      provider.walkingRoute({ origin: { longitude: 1, latitude: 1 }, destination: { longitude: 2, latitude: 2 } }),
      (error: unknown) => error instanceof AppError && error.code === 'MAP_ROUTE_INVALID_RESPONSE',
    )
  } finally {
    globalThis.fetch = original
  }
})
