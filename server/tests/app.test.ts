import test from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { buildApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'

async function createTestApp() {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_URL: 'postgresql://localhost/test' })
  const pool = {
    query: async (text: string) => {
      if (text === 'SELECT 1') return { rows: [{ ok: 1 }], rowCount: 1 }
      throw new Error('Unexpected database query in HTTP contract test')
    },
  } as unknown as Pool
  return buildApp({ config, pool })
}

test('health and readiness expose minimal public responses', async () => {
  const app = await createTestApp()
  const health = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(health.statusCode, 200)
  assert.equal(health.json().status, 'ok')
  const ready = await app.inject({ method: 'GET', url: '/api/ready' })
  assert.equal(ready.statusCode, 200)
  assert.deepEqual(ready.json(), { status: 'ready' })
  await app.close()
})

test('logout returns the frontend contract and clears the cookie', async () => {
  const app = await createTestApp()
  const response = await app.inject({ method: 'POST', url: '/api/auth/logout' })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { ok: true })
  const cookieHeader = response.headers['set-cookie']
  assert.match(Array.isArray(cookieHeader) ? cookieHeader.join(';') : cookieHeader ?? '', /td_session=/)
  await app.close()
})

test('register requires a display name and me requires a session', async () => {
  const app = await createTestApp()
  const registration = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'user@example.com', password: 'long-enough-password', inviteCode: 'TRIP-TEST-TEST-TEST' },
  })
  assert.equal(registration.statusCode, 400)
  assert.equal(registration.json().error.code, 'VALIDATION_ERROR')
  const me = await app.inject({ method: 'GET', url: '/api/auth/me' })
  assert.equal(me.statusCode, 401)
  assert.equal(me.json().error.code, 'UNAUTHENTICATED')
  await app.close()
})
