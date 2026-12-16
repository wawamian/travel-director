import test from 'node:test'
import assert from 'node:assert/strict'
import { AppError } from '../src/lib/errors.js'
import { AmapPoiProvider } from '../src/providers/amap.js'
import { OpenAiCompatibleProvider } from '../src/providers/openai-compatible.js'

async function withFetchResponse(response: Response, work: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = async () => response
  try {
    await work()
  } finally {
    globalThis.fetch = original
  }
}

test('AMap schema and malformed JSON failures are provider 502 errors, not request 400 errors', async () => {
  const provider = new AmapPoiProvider('not-a-real-key', 'http://localhost:9999', 1000)
  await withFetchResponse(new Response(JSON.stringify({ status: '1', pois: 'invalid' }), { status: 200 }), async () => {
    await assert.rejects(
      provider.searchPois({ destination: 'Quanzhou', keywords: [] }),
      (error: unknown) => error instanceof AppError && error.statusCode === 502 && error.code === 'MAP_PROVIDER_INVALID_RESPONSE',
    )
  })
  await withFetchResponse(new Response('not-json', { status: 200 }), async () => {
    await assert.rejects(
      provider.searchPois({ destination: 'Quanzhou', keywords: [] }),
      (error: unknown) => error instanceof AppError && error.statusCode === 502 && error.code === 'MAP_PROVIDER_INVALID_RESPONSE',
    )
  })
})

test('OpenAI-compatible schema and malformed JSON failures use MODEL_PROVIDER_INVALID_RESPONSE', async () => {
  const provider = new OpenAiCompatibleProvider('not-a-real-key', 'http://localhost:9999/v1', 'test-model', 1000)
  const input = { destination: 'Quanzhou', brief: {}, candidates: [] }
  await withFetchResponse(new Response(JSON.stringify({ unexpected: true }), { status: 200 }), async () => {
    await assert.rejects(
      provider.generateTravelPlan(input),
      (error: unknown) => error instanceof AppError && error.statusCode === 502 && error.code === 'MODEL_PROVIDER_INVALID_RESPONSE',
    )
  })
  await withFetchResponse(new Response('not-json', { status: 200 }), async () => {
    await assert.rejects(
      provider.generateTravelPlan(input),
      (error: unknown) => error instanceof AppError && error.statusCode === 502 && error.code === 'MODEL_PROVIDER_INVALID_RESPONSE',
    )
  })
})
