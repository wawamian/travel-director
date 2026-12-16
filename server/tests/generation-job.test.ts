import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.js'
import { serializeGenerationJob, type GenerationJobRow } from '../src/generation/job.js'
import { OpenAiCompatibleProvider } from '../src/providers/openai-compatible.js'

function jobFixture(): GenerationJobRow {
  const now = new Date('2026-01-01T00:00:00Z')
  return {
    id: '00000000-0000-4000-8000-000000000001',
    trip_id: '00000000-0000-4000-8000-000000000002',
    user_id: '00000000-0000-4000-8000-000000000003',
    idempotency_key: 'test-key-123456',
    expected_revision: 4,
    destination: 'Private destination not returned by job API',
    keywords: ['private-input'],
    status: 'succeeded',
    error_code: null,
    plan_ids: ['plan-a'],
    result_revision: 5,
    candidate_count: 7,
    attempt_count: 1,
    locked_by: 'worker-test',
    lease_id: '00000000-0000-4000-8000-000000000004',
    created_at: now,
    updated_at: now,
    started_at: now,
    completed_at: now,
    heartbeat_at: now,
  }
}

test('job API exposes progress and result summaries without copying brief or plans', () => {
  const serialized = serializeGenerationJob(jobFixture())
  assert.deepEqual(serialized.planIds, ['plan-a'])
  assert.equal(serialized.revision, 5)
  assert.equal(serialized.candidateCount, 7)
  assert.equal(serialized.error, null)
  assert.equal('plans' in serialized, false)
  assert.equal('brief' in serialized, false)
  assert.equal('destination' in serialized, false)
  assert.equal('keywords' in serialized, false)
})

test('generation quotas and worker concurrency have conservative defaults', () => {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://localhost/test' })
  assert.equal(config.GENERATION_USER_DAILY_LIMIT, 5)
  assert.equal(config.GENERATION_TRIP_HOURLY_LIMIT, 3)
  assert.equal(config.GENERATION_WORKER_CONCURRENCY, 2)
  assert.equal(config.GENERATION_MODEL_MAX_TOKENS, 4000)
})

test('OpenAI-compatible requests enforce the configured output token limit', async () => {
  const originalFetch = globalThis.fetch
  let requestBody = ''
  globalThis.fetch = async (_input, init) => {
    requestBody = String(init?.body ?? '')
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"plans":[]}' } }] }), { status: 200 })
  }
  try {
    const provider = new OpenAiCompatibleProvider('not-a-real-key', 'http://localhost:9999/v1', 'test-model', 1000, 1234)
    await provider.generateTravelPlan({ destination: 'Quanzhou', brief: {}, candidates: [] })
    assert.equal(JSON.parse(requestBody).max_tokens, 1234)
  } finally {
    globalThis.fetch = originalFetch
  }
})
