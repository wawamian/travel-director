import test from 'node:test'
import assert from 'node:assert/strict'
import { AmapStaticMapProvider, staticMapParameters } from '../src/providers/amap-static.js'
import { AppError } from '../src/lib/errors.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z3k8AAAAASUVORK5CYII=', 'base64')

test('static map parameters are deterministic and preserve activity marker order', () => {
  const single = staticMapParameters([{ longitude: 118.1, latitude: 25.1, position: 1 }])
  assert.equal(single.location, '118.100000,25.100000')
  assert.equal(single.zoom, '15')
  assert.equal(single.size, '750*560')
  const points = [
    { longitude: 118.2, latitude: 25.2, position: 2 },
    { longitude: 118.1, latitude: 25.1, position: 4 },
  ]
  const first = staticMapParameters(points)
  assert.deepEqual(staticMapParameters(points), first)
  assert.match(first.markers, /2:118\.2,25\.2;.*4:118\.1,25\.1/)
  const wide = staticMapParameters([
    { longitude: 10, latitude: 10, position: 1 }, { longitude: 80, latitude: 40, position: 2 },
  ])
  assert.ok(Number(wide.zoom) < Number(first.zoom))
})

test('static map provider returns validated binary PNG without exposing the upstream URL', async () => {
  const original = globalThis.fetch
  let captured: URL | undefined
  globalThis.fetch = async (input) => {
    captured = new URL(String(input))
    return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } })
  }
  try {
    const provider = new AmapStaticMapProvider('not-a-real-key', 'http://localhost:9999', 1000)
    const image = await provider.renderPng([{ longitude: 118.1, latitude: 25.1, position: 1 }])
    assert.equal(image.equals(png), true)
    assert.equal(captured!.pathname, '/v3/staticmap')
    assert.equal(captured!.searchParams.get('size'), '750*560')
  } finally {
    globalThis.fetch = original
  }
})

test('static map rejects wrong content type, excessive size and invalid PNG bytes', async () => {
  const original = globalThis.fetch
  const provider = new AmapStaticMapProvider('not-a-real-key', 'http://localhost:9999', 1000)
  const input = [{ longitude: 118.1, latitude: 25.1, position: 1 }]
  try {
    globalThis.fetch = async () => new Response(png, { status: 200, headers: { 'content-type': 'application/json' } })
    await assert.rejects(provider.renderPng(input), (error: unknown) => error instanceof AppError && error.code === 'MAP_STATIC_INVALID_RESPONSE')
    globalThis.fetch = async () => new Response(png, { status: 200, headers: { 'content-type': 'image/png', 'content-length': '5000001' } })
    await assert.rejects(provider.renderPng(input), (error: unknown) => error instanceof AppError && error.code === 'MAP_STATIC_TOO_LARGE')
    globalThis.fetch = async () => new Response(Buffer.from('not-a-png'), { status: 200, headers: { 'content-type': 'image/png' } })
    await assert.rejects(provider.renderPng(input), (error: unknown) => error instanceof AppError && error.code === 'MAP_STATIC_INVALID_RESPONSE')
  } finally {
    globalThis.fetch = original
  }
})
