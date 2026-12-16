import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createEmailVerificationToken,
  createInviteCode,
  createSessionToken,
  hashInviteCode,
  hashPassword,
  hashToken,
  normalizeEmail,
  verifyPassword,
  verifyPasswordOrDummy,
} from '../src/lib/crypto.js'

test('password hashing uses a random salt and verifies the correct password', async () => {
  const first = await hashPassword('correct-horse-battery')
  const second = await hashPassword('correct-horse-battery')
  assert.match(first, /^scrypt\$16384\$8\$1\$/)
  assert.notEqual(first, second)
  assert.equal(await verifyPassword('correct-horse-battery', first), true)
  assert.equal(await verifyPassword('wrong-password', first), false)
  assert.equal(await verifyPassword('correct-horse-battery', 'invalid'), false)
})

test('dummy verification does not accept a missing user password', async () => {
  assert.equal(await verifyPasswordOrDummy('any-password'), false)
})

test('session tokens are random and only their deterministic hash is persisted', () => {
  const first = createSessionToken()
  const second = createSessionToken()
  assert.notEqual(first, second)
  assert.ok(first.length >= 40)
  assert.equal(hashToken(first), hashToken(first))
  const verification = createEmailVerificationToken()
  assert.notEqual(verification, first)
  assert.equal(hashToken(verification).length, 64)
  assert.notEqual(hashToken(first), hashToken(second))
  assert.match(hashToken(first), /^[a-f0-9]{64}$/)
  assert.equal(hashToken(first).includes(first), false)
})

test('invite codes are normalized before hashing', () => {
  const invite = createInviteCode()
  assert.match(invite, /^TRIP-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/)
  assert.equal(hashInviteCode(invite), hashInviteCode(invite.toLowerCase()))
  assert.notEqual(hashInviteCode(invite), invite)
  assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com')
})
