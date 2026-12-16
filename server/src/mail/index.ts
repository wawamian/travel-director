import type { AppConfig } from '../config.js'
import { FileMailer } from './file.js'
import { SmtpMailer } from './smtp.js'
import type { Mailer } from './types.js'

export function createMailer(config: AppConfig): Mailer {
  return config.MAIL_PROVIDER === 'smtp' ? new SmtpMailer(config) : new FileMailer(config.FILE_MAIL_OUTBOX)
}

export function verificationUrl(config: AppConfig, userId: string, token: string) {
  const url = new URL('/verify-email', config.PUBLIC_APP_URL)
  url.hash = new URLSearchParams({ userId, token }).toString()
  return url.toString()
}

export function passwordResetUrl(config: AppConfig, userId: string, token: string) {
  const url = new URL('/reset-password', config.PUBLIC_APP_URL)
  url.hash = new URLSearchParams({ userId, token }).toString()
  return url.toString()
}
