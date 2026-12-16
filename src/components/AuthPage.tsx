import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Ticket,
  UserRound,
} from 'lucide-react'
import { ApiError, apiClient } from '../api/client'
import type { User } from '../api/client'
import { Brand } from './Ui'

type AuthMode = 'login' | 'register'
type FieldName = 'email' | 'password' | 'displayName' | 'inviteCode'
type FieldErrors = Partial<Record<FieldName, string>>

interface AuthValues {
  email: string
  password: string
  displayName: string
  inviteCode: string
}

export interface AuthPageProps {
  onSuccess: (user: User) => void | Promise<void>
  onContinueDemo?: () => void
  onForgotPassword?: () => void
}

function validate(mode: AuthMode, values: AuthValues): FieldErrors {
  const errors: FieldErrors = {}
  const email = values.email.trim()

  if (!email) errors.email = '请输入邮箱。'
  else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = '请输入有效的邮箱地址。'
  }

  if (!values.password) errors.password = '请输入密码。'
  else if (values.password.length < 12) errors.password = '密码至少需要 12 个字符。'
  else if (values.password.length > 128) errors.password = '密码不能超过 128 个字符。'

  if (mode === 'register') {
    const displayName = values.displayName.trim()
    if (!displayName) errors.displayName = '请输入显示名称。'
    else if (displayName.length > 40) errors.displayName = '显示名称不能超过 40 个字符。'
    if (!values.inviteCode.trim()) errors.inviteCode = '注册公测账号需要邀请码。'
  }

  return errors
}

function requestErrorMessage(error: unknown, mode: AuthMode) {
  if (error instanceof ApiError) {
    if (mode === 'login' && error.status === 401) {
      return '邮箱或密码不正确，请重新输入。'
    }
    if (mode === 'register' && error.status === 409) {
      return '该邮箱可能已经注册，请直接登录或尝试找回密码。'
    }
    if (error.code === 'INVITE_INVALID') return '邀请码无效、已过期或已达到使用上限。'
    if (error.code === 'EMAIL_REGISTERED') return '该邮箱已注册，请直接登录。'
    if (error.code === 'INVALID_CREDENTIALS') return '邮箱或密码不正确，请重新输入。'
    if (error.code === 'EMAIL_NOT_VERIFIED') return '邮箱尚未验证，请查收验证邮件或重新发送。'
    if (error.code === 'EMAIL_DELIVERY_FAILED') return '账号已创建，但验证邮件暂未送达，请稍后重发。'
    if (error.code === 'VERIFICATION_TOKEN_INVALID') return '验证链接无效、已过期或已使用，请重新发送。'
    if (error.code === 'MEMBER_EMAIL_NOT_VERIFIED') return '该邮箱尚未完成验证，验证后才能加入协作。'
    if (error.status === 429) return '尝试次数过多，请稍后再试。'
    return error.message
  }
  return '操作未完成，请稍后重试。'
}

export function AuthPage({ onSuccess, onContinueDemo, onForgotPassword }: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>('login')
  const [values, setValues] = useState<AuthValues>({
    email: '',
    password: '',
    displayName: '',
    inviteCode: '',
  })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null)
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null)

  const changeMode = (nextMode: AuthMode) => {
    if (submitting || nextMode === mode) return
    setMode(nextMode)
    setValues((current) => ({ ...current, password: '', inviteCode: '' }))
    setFieldErrors({})
    setFormError(null)
    setShowPassword(false)
  }

  const updateField = (field: FieldName, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
    setFormError(null)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    const errors = validate(mode, values)
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setFormError('请先检查标出的输入项。')
      return
    }

    setSubmitting(true)
    setFormError(null)
    setFieldErrors({})

    try {
      const email = values.email.trim()
      if (mode === 'login') {
        const result = await apiClient.login({ email, password: values.password })
        await onSuccess(result.user)
      } else {
        const result = await apiClient.register({
          email,
          password: values.password,
          displayName: values.displayName.trim(),
          inviteCode: values.inviteCode.trim(),
        })
        setPendingVerificationEmail(result.email)
        setVerificationMessage('如果邮件未出现在收件箱，请检查垃圾邮件，或使用下方按钮重新发送。')
      }
    } catch (error) {
      const email = values.email.trim()
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setPendingVerificationEmail(email)
        setVerificationMessage('这个邮箱还未完成验证。你可以重新发送验证邮件。')
      } else if (error instanceof ApiError && error.code === 'EMAIL_DELIVERY_FAILED' && mode === 'register') {
        setPendingVerificationEmail(email)
        setVerificationMessage('账号已创建，但邮件暂未投递成功。请稍后重发，不需要再次注册。')
      }
      setFormError(requestErrorMessage(error, mode))
    } finally {
      setSubmitting(false)
    }
  }

  const returnHome = () => {
    if (onContinueDemo) onContinueDemo()
    else window.location.assign('/')
  }

  const resendVerification = async () => {
    if (!pendingVerificationEmail || submitting) return
    setSubmitting(true)
    setFormError(null)
    try {
      await apiClient.resendVerification(pendingVerificationEmail)
      setVerificationMessage('如果该邮箱仍需验证，新的验证邮件将会发送。旧链接会失效，请使用最新邮件。')
    } catch (error) {
      setFormError(requestErrorMessage(error, 'register'))
    } finally {
      setSubmitting(false)
    }
  }

  if (pendingVerificationEmail) {
    return <main className="auth-page"><header className="auth-header"><Brand onClick={returnHome} /><span className="auth-beta-badge">邮箱验证</span></header><section className="auth-panel auth-verification-panel" aria-labelledby="verification-title"><span className="auth-verification-icon"><Mail size={28} /></span><p className="auth-eyebrow">VERIFY YOUR EMAIL</p><h1 id="verification-title">请验证你的邮箱。</h1><p>我们已向 <strong>{pendingVerificationEmail}</strong> 发送验证链接。验证后才能登录，也才能被邀请进入他人的私密行程。</p>{verificationMessage && <div className="auth-verification-notice">{verificationMessage}</div>}{formError && <div className="auth-form-error" role="alert">{formError}</div>}<button className="auth-submit" type="button" disabled={submitting} onClick={() => void resendVerification()}>{submitting ? <><LoaderCircle size={18} />正在重发…</> : '重发验证邮件'}</button><button className="auth-demo-button" type="button" onClick={() => { setPendingVerificationEmail(null); setMode('login'); setValues((current) => ({ ...current, password: '', inviteCode: '' })); setFormError(null) }}>返回账号登录</button><footer className="auth-legal"><span>查看</span><a href="/terms">服务条款</a><span>和</span><a href="/privacy">隐私政策</a></footer></section></main>
  }

  return (
    <main className="auth-page">
      <header className="auth-header">
        <Brand onClick={returnHome} />
        <span className="auth-beta-badge">邀请制公测</span>
      </header>

      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-intro">
          <p className="auth-eyebrow">WELCOME TO TRIP DIRECTOR</p>
          <h1 id="auth-title">{mode === 'login' ? '欢迎回来，继续导演旅程。' : '领取你的公测入场券。'}</h1>
          <p>
            首版为邀请制公测。已有账号可直接登录；新用户需要有效邀请码注册，
            登录不需要邀请码。
          </p>
        </div>

        <div className="auth-mode-switch" aria-label="选择登录或注册">
          <button
            type="button"
            className={mode === 'login' ? 'auth-mode-active' : ''}
            aria-pressed={mode === 'login'}
            disabled={submitting}
            onClick={() => changeMode('login')}
          >
            账号登录
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'auth-mode-active' : ''}
            aria-pressed={mode === 'register'}
            disabled={submitting}
            onClick={() => changeMode('register')}
          >
            邀请码注册
          </button>
        </div>

        <form className="auth-form" onSubmit={submit} noValidate aria-busy={submitting}>
          {mode === 'register' && (
            <div className="auth-field">
              <label htmlFor="auth-display-name">显示名称</label>
              <div className="auth-input-wrap">
                <UserRound size={18} aria-hidden="true" />
                <input
                  id="auth-display-name"
                  name="displayName"
                  type="text"
                  autoComplete="nickname"
                  maxLength={40}
                  value={values.displayName}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.displayName)}
                  aria-describedby={fieldErrors.displayName ? 'auth-display-name-error' : undefined}
                  onChange={(event) => updateField('displayName', event.target.value)}
                  placeholder="同行者将如何称呼你"
                />
              </div>
              {fieldErrors.displayName && <p className="auth-field-error" id="auth-display-name-error">{fieldErrors.displayName}</p>}
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="auth-email">邮箱</label>
            <div className="auth-input-wrap">
              <Mail size={18} aria-hidden="true" />
              <input
                id="auth-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={254}
                value={values.email}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                onChange={(event) => updateField('email', event.target.value)}
                placeholder="name@example.com"
              />
            </div>
            {fieldErrors.email && <p className="auth-field-error" id="auth-email-error">{fieldErrors.email}</p>}
          </div>

          <div className="auth-field">
            <label htmlFor="auth-password">密码</label>
            <div className="auth-input-wrap">
              <LockKeyhole size={18} aria-hidden="true" />
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={12}
                maxLength={128}
                value={values.password}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'auth-password-error' : 'auth-password-hint'}
                onChange={(event) => updateField('password', event.target.value)}
                placeholder="至少 12 个字符"
              />
              <button
                type="button"
                className="auth-password-toggle"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                disabled={submitting}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {fieldErrors.password
              ? <p className="auth-field-error" id="auth-password-error">{fieldErrors.password}</p>
              : <p className="auth-field-hint" id="auth-password-hint">密码仅通过加密连接提交，不会保存在浏览器本地存储中。</p>}
          </div>

          {mode === 'register' && (
            <div className="auth-field">
              <label htmlFor="auth-invite-code">邀请码</label>
              <div className="auth-input-wrap">
                <Ticket size={18} aria-hidden="true" />
                <input
                  id="auth-invite-code"
                  name="inviteCode"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  value={values.inviteCode}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.inviteCode)}
                  aria-describedby={fieldErrors.inviteCode ? 'auth-invite-code-error' : undefined}
                  onChange={(event) => updateField('inviteCode', event.target.value)}
                  placeholder="输入公测邀请码"
                />
              </div>
              {fieldErrors.inviteCode && <p className="auth-field-error" id="auth-invite-code-error">{fieldErrors.inviteCode}</p>}
            </div>
          )}

          {formError && <div className="auth-form-error" role="alert">{formError}</div>}

          <button className="auth-submit" type="submit" disabled={submitting}>
            {submitting
              ? <><LoaderCircle size={18} aria-hidden="true" />正在{mode === 'login' ? '登录' : '注册'}…</>
              : <>{mode === 'login' ? '登录并查看行程' : '注册公测账号'}<ArrowRight size={18} aria-hidden="true" /></>}
          </button>
        </form>

        {mode === 'login' && onForgotPassword && <button className="auth-forgot-button" type="button" onClick={onForgotPassword}>忘记密码？通过邮箱重设</button>}

        <div className="auth-security-note">
          <ShieldCheck size={17} aria-hidden="true" />
          <p>会话由安全 Cookie 维护。请勿在公共设备上保存密码或分享邀请码。</p>
        </div>

        {onContinueDemo && (
          <button className="auth-demo-button" type="button" disabled={submitting} onClick={onContinueDemo}>
            暂时没有邀请码？继续体验演示
          </button>
        )}

        <footer className="auth-legal">
          <span>继续即表示你同意</span>
          <a href="/terms">服务条款</a>
          <span>和</span>
          <a href="/privacy">隐私政策</a>
        </footer>
      </section>
    </main>
  )
}
