import nodemailer from 'nodemailer'
import type { AppConfig } from '../config.js'
import type { Mailer, PasswordResetEmailInput, VerificationEmailInput } from './types.js'

export class SmtpMailer implements Mailer {
  private readonly transport

  constructor(config: AppConfig) {
    this.transport = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD },
    })
    this.from = config.SMTP_FROM!
  }

  private readonly from: string

  async sendVerificationEmail(input: VerificationEmailInput) {
    await this.transport.sendMail({
      from: this.from,
      to: input.to,
      subject: '验证你的旅行导演邮箱',
      text: `你好，${input.displayName}。请打开以下链接完成邮箱验证：\n${input.verificationUrl}`,
      html: `<p>你好，${escapeHtml(input.displayName)}。</p><p><a href="${encodeURI(input.verificationUrl)}">点击完成邮箱验证</a></p>`,
    })
  }
  async sendPasswordResetEmail(input: PasswordResetEmailInput) {
    await this.transport.sendMail({
      from: this.from,
      to: input.to,
      subject: '重置你的旅行导演密码',
      text: `你好，${input.displayName}。请打开以下链接重置密码：\n${input.resetUrl}`,
      html: `<p>你好，${escapeHtml(input.displayName)}。</p><p><a href="${encodeURI(input.resetUrl)}">点击重置密码</a></p>`,
    })
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}
