import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.js'
import { getPoiProvider, getTravelModelProvider } from '../src/providers/index.js'

test('provider factories return explicit 503 errors when unconfigured', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://localhost/test',
    AMAP_WEB_SERVICE_KEY: '',
    LLM_API_KEY: '',
    LLM_BASE_URL: '',
    LLM_MODEL: '',
  })
  assert.throws(() => getPoiProvider(config), /Map provider is not configured/)
  assert.throws(() => getTravelModelProvider(config), /Model provider is not configured/)
})

test('production cookies default to Secure and host/port have integration defaults', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost/test',
    PUBLIC_APP_URL: 'https://travel.example.test',
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'test-user',
    SMTP_PASSWORD: 'test-password',
    SMTP_FROM: 'Travel <mail@example.test>',
  })
  assert.equal(config.COOKIE_SECURE, true)
  assert.equal(config.HOST, '0.0.0.0')
  assert.equal(config.PORT, 3001)
})

test('production refuses missing SMTP or a non-HTTPS public application URL', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://localhost/test' }), /PUBLIC_APP_URL/)
  assert.throws(() => loadConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost/test',
    PUBLIC_APP_URL: 'http://travel.example.test',
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'test-user',
    SMTP_PASSWORD: 'test-password',
    SMTP_FROM: 'mail@example.test',
  }), /PUBLIC_APP_URL must use HTTPS/)
})

test('development defaults to a local file outbox and localhost verification links', () => {
  const config = loadConfig({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://localhost/test' })
  assert.equal(config.MAIL_PROVIDER, 'file')
  assert.equal(config.PUBLIC_APP_URL, 'http://localhost:4173/')
  assert.equal(config.PASSWORD_RESET_TTL_MINUTES, 30)
})

test('production upstream base URLs require HTTPS while local development may use HTTP', () => {
  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost/test',
    PUBLIC_APP_URL: 'https://travel.example.test',
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'test-user',
    SMTP_PASSWORD: 'test-password',
    SMTP_FROM: 'mail@example.test',
  }
  assert.throws(() => loadConfig({ ...production, AMAP_API_BASE: 'http://restapi.example.test' }), /AMAP_API_BASE must use HTTPS/)
  assert.throws(() => loadConfig({ ...production, LLM_BASE_URL: 'http://llm.example.test/v1' }), /LLM_BASE_URL must use HTTPS/)
  const development = loadConfig({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://localhost/test',
    AMAP_API_BASE: 'http://localhost:8000',
    LLM_BASE_URL: 'http://localhost:9000/v1',
  })
  assert.equal(development.AMAP_API_BASE, 'http://localhost:8000')
  assert.equal(development.LLM_BASE_URL, 'http://localhost:9000/v1')
})
