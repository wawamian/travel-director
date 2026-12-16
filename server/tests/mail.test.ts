import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.js'
import { passwordResetUrl, verificationUrl } from '../src/mail/index.js'
import { TestMailer } from './mailer-support.js'

test('verification links carry the random token only in the mail payload', async () => {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://localhost/test' })
  const mailer = new TestMailer()
  const token = 'unit-test-verification-token-not-a-real-secret'
  await mailer.sendVerificationEmail({
    to: 'person@example.test',
    displayName: 'Test Person',
    verificationUrl: verificationUrl(config, '00000000-0000-4000-8000-000000000000', token),
  })
  const message = mailer.messages[0]!
  const url = new URL(message.verificationUrl)
  assert.equal(url.pathname, '/verify-email')
  assert.equal(url.search, '')
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''))
  assert.equal(fragment.get('userId'), '00000000-0000-4000-8000-000000000000')
  assert.equal(fragment.get('token'), token)
  assert.equal(mailer.tokenFor('person@example.test').token, token)
  const resetUrl = passwordResetUrl(config, '00000000-0000-4000-8000-000000000000', token)
  await mailer.sendPasswordResetEmail({ to: 'person@example.test', displayName: 'Test Person', resetUrl })
  assert.equal(new URL(resetUrl).search, '')
  assert.equal(mailer.resetTokenFor('person@example.test').token, token)
})
