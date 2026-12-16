export interface VerificationEmailInput {
  to: string
  displayName: string
  verificationUrl: string
}

export interface PasswordResetEmailInput {
  to: string
  displayName: string
  resetUrl: string
}

export interface Mailer {
  sendVerificationEmail(input: VerificationEmailInput): Promise<void>
  sendPasswordResetEmail(input: PasswordResetEmailInput): Promise<void>
}
