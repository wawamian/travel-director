import type { Mailer, PasswordResetEmailInput, VerificationEmailInput } from '../src/mail/types.js'

function fragmentToken(url: string) {
  const parsed = new URL(url)
  const token = new URLSearchParams(parsed.hash.replace(/^#/, '')).get('token')
  if (!token) throw new Error('Mail URL did not contain a fragment token')
  return token
}

export class TestMailer implements Mailer {
  readonly messages: VerificationEmailInput[] = []
  readonly resetMessages: PasswordResetEmailInput[] = []
  failNext = false

  async sendVerificationEmail(input: VerificationEmailInput) {
    if (this.failNext) {
      this.failNext = false
      throw new Error('Disposable test mail failure')
    }
    this.messages.push({ ...input })
  }

  async sendPasswordResetEmail(input: PasswordResetEmailInput) {
    if (this.failNext) {
      this.failNext = false
      throw new Error('Disposable test mail failure')
    }
    this.resetMessages.push({ ...input })
  }

  tokenFor(to: string) {
    const message = [...this.messages].reverse().find((candidate) => candidate.to === to)
    if (!message) throw new Error('Expected a captured verification email')
    return { token: fragmentToken(message.verificationUrl), message }
  }

  resetTokenFor(to: string) {
    const message = [...this.resetMessages].reverse().find((candidate) => candidate.to === to)
    if (!message) throw new Error('Expected a captured password reset email')
    return { token: fragmentToken(message.resetUrl), message }
  }
}
