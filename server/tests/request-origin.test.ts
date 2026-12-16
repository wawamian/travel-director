import test from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { buildApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { TestMailer } from './mailer-support.js'

function fakePool() {
  return { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Pool
}

function productionEnvironment() {
  return {
    NODE_ENV: 'production',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://localhost/test',
    PUBLIC_APP_URL: 'https://travel.example.test',
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'test-user',
    SMTP_PASSWORD: 'test-password',
    SMTP_FROM: 'mail@example.test',
  }
}

test('test requests may omit Origin but explicit invalid origins and null are rejected', async () => {
  const config = loadConfig({
    NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_URL: 'postgresql://localhost/test',
    CORS_ORIGIN: 'https://partner.example.test',
  })
  const app = await buildApp({ config, pool: fakePool(), mailer: new TestMailer() })
  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/logout' })).statusCode, 200)
  for (const origin of ['null', 'https://attacker.example.test']) {
    const response = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { origin } })
    assert.equal(response.statusCode, 403)
    assert.equal(response.json().error.code, 'ORIGIN_FORBIDDEN')
  }
  assert.equal((await app.inject({
    method: 'POST', url: '/api/auth/logout', headers: { origin: 'https://partner.example.test' },
  })).statusCode, 200)
  assert.equal((await app.inject({
    method: 'POST', url: '/api/auth/logout', headers: { referer: 'http://localhost:4173/some/page' },
  })).statusCode, 200)
  await app.close()
})

test('production write requests require an exact allowed Origin or Referer', async () => {
  const app = await buildApp({ config: loadConfig(productionEnvironment()), pool: fakePool(), mailer: new TestMailer() })
  const missing = await app.inject({ method: 'POST', url: '/api/auth/logout' })
  assert.equal(missing.statusCode, 403)
  assert.equal(missing.json().error.code, 'ORIGIN_FORBIDDEN')
  const mismatched = await app.inject({
    method: 'POST', url: '/api/auth/logout', headers: { origin: 'https://attacker.example.test' },
  })
  assert.equal(mismatched.statusCode, 403)
  const allowedOrigin = await app.inject({
    method: 'POST', url: '/api/auth/logout', headers: { origin: 'https://travel.example.test' },
  })
  assert.equal(allowedOrigin.statusCode, 200)
  const allowedReferer = await app.inject({
    method: 'POST', url: '/api/auth/logout', headers: { referer: 'https://travel.example.test/trips/123' },
  })
  assert.equal(allowedReferer.statusCode, 200)
  const read = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(read.statusCode, 200)
  await app.close()
})
