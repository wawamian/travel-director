import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Mailer, PasswordResetEmailInput, VerificationEmailInput } from './types.js'

export class FileMailer implements Mailer {
  constructor(private readonly directory: string) {}

  async sendVerificationEmail(input: VerificationEmailInput) {
    await this.writeMessage('email-verification', input)
  }

  async sendPasswordResetEmail(input: PasswordResetEmailInput) {
    await this.writeMessage('password-reset', input)
  }

  private async writeMessage(type: string, input: VerificationEmailInput | PasswordResetEmailInput) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const filename = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.json`
    const filePath = path.join(this.directory, filename)
    await writeFile(filePath, JSON.stringify({
      type,
      createdAt: new Date().toISOString(),
      ...input,
    }, null, 2), { encoding: 'utf8', mode: 0o600 })
  }
}
