import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

function scryptAsync(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derived) => {
      if (error) reject(error)
      else resolve(derived)
    })
  })
}
const SCRYPT_N = 16_384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_LENGTH = 64
const DUMMY_HASH = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$AAAAAAAAAAAAAAAAAAAAAA==$${'A'.repeat(86)}`

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const derived = await scryptAsync(password, salt, KEY_LENGTH, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`
}

export async function verifyPassword(password: string, encoded: string) {
  try {
    const [algorithm, n, r, p, saltText, hashText] = encoded.split('$')
    if (algorithm !== 'scrypt' || !n || !r || !p || !saltText || !hashText) return false
    const salt = Buffer.from(saltText, 'base64')
    const expected = Buffer.from(hashText, 'base64')
    const actual = await scryptAsync(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    })
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export async function verifyPasswordOrDummy(password: string, encoded?: string) {
  return verifyPassword(password, encoded ?? DUMMY_HASH)
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function hashToken(token: string) {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function createEmailVerificationToken() {
  return randomBytes(32).toString('base64url')
}

export function createPasswordResetToken() {
  return randomBytes(32).toString('base64url')
}

export function createInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(15)
  const body = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
  return `TRIP-${body.slice(0, 5)}-${body.slice(5, 10)}-${body.slice(10, 15)}`
}

export function normalizeInviteCode(code: string) {
  return code.trim().toUpperCase()
}

export function hashInviteCode(code: string) {
  return hashToken(normalizeInviteCode(code))
}
