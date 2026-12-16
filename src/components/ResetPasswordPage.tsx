import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, KeyRound, LoaderCircle, Mail } from 'lucide-react'
import { ApiError, apiClient } from '../api/client'
import { Brand } from './Ui'

export function ResetPasswordPage({ onGoLogin }: { onGoLogin: () => void }) {
  const query = new URLSearchParams(window.location.search)
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const userId = fragment.get('userId') ?? query.get('userId')
  const token = fragment.get('token') ?? query.get('token')
  const resetting = Boolean(userId && token)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [completed, setCompleted] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    if (resetting) {
      if (password.length < 12 || password.length > 128) return setError('新密码需要 12–128 个字符。')
      if (password !== confirmation) return setError('两次输入的密码不一致。')
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('请输入有效邮箱。')

    setSubmitting(true)
    try {
      if (resetting && userId && token) await apiClient.resetPassword(userId, token, password)
      else await apiClient.forgotPassword(email.trim())
      window.history.replaceState({}, '', window.location.pathname)
      setCompleted(true)
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === 'RESET_TOKEN_INVALID'
        ? '重设链接无效、已过期或已使用，请重新申请。'
        : '暂时无法完成操作，请稍后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  return <main className="auth-page"><header className="auth-header"><Brand onClick={onGoLogin} /><span className="auth-beta-badge">账号安全</span></header><section className="auth-panel auth-verification-panel"><span className="auth-verification-icon">{resetting ? <KeyRound size={28} /> : <Mail size={28} />}</span><p className="auth-eyebrow">PASSWORD RECOVERY</p>{completed ? <><h1>{resetting ? '密码已重设。' : '请检查你的邮箱。'}</h1><p>{resetting ? '旧登录会话已撤销，请使用新密码重新登录。' : '如果该邮箱可以重设密码，邮件将会发送。请不要把链接转发给其他人。'}</p><button className="auth-submit" type="button" onClick={onGoLogin}>返回账号登录<ArrowRight size={18} /></button></> : <><h1>{resetting ? '设置一个新密码。' : '找回账号密码。'}</h1><p>{resetting ? '重设成功后，这个账号的旧会话将全部失效。' : '输入注册邮箱。无论邮箱是否存在，页面都会显示相同结果，以保护账号隐私。'}</p><form className="auth-form account-reset-form" onSubmit={submit}>{!resetting && <label>注册邮箱<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="name@example.com" /></label>}{resetting && <><label>新密码<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={12} maxLength={128} /></label><label>再次输入新密码<input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" minLength={12} maxLength={128} /></label></>}{error && <div className="auth-form-error" role="alert">{error}</div>}<button className="auth-submit" type="submit" disabled={submitting}>{submitting ? <><LoaderCircle size={18} />正在提交…</> : resetting ? '重设密码' : '发送重设邮件'}</button></form><button className="auth-demo-button" type="button" onClick={onGoLogin}>返回账号登录</button></>}</section></main>
}
