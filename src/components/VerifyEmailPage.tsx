import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CircleAlert, LoaderCircle, ShieldCheck } from 'lucide-react'
import { ApiError, apiClient } from '../api/client'
import type { User } from '../api/client'
import { Brand } from './Ui'

interface VerifyEmailPageProps {
  onSuccess: (user: User) => void | Promise<void>
  onGoLogin: () => void
}

export function VerifyEmailPage({ onSuccess, onGoLogin }: VerifyEmailPageProps) {
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)
  const mounted = useRef(false)
  const onSuccessRef = useRef(onSuccess)
  onSuccessRef.current = onSuccess

  useEffect(() => {
    mounted.current = true
    if (started.current) return () => { mounted.current = false }
    started.current = true
    const query = new URLSearchParams(window.location.search)
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const userId = fragment.get('userId') ?? query.get('userId')
    const token = fragment.get('token') ?? query.get('token')
    window.history.replaceState({}, '', window.location.pathname)
    if (!userId || !token) {
      setError('验证链接缺少必要参数，请使用最新邮件中的完整链接。')
      return () => { mounted.current = false }
    }

    apiClient.verifyEmail(userId, token)
      .then(async (result) => {
        if (mounted.current) await onSuccessRef.current(result.user)
      })
      .catch((reason: unknown) => {
        if (!mounted.current) return
        setError(reason instanceof ApiError && reason.code === 'VERIFICATION_TOKEN_INVALID'
          ? '验证链接无效、已过期或已使用。请返回登录页重新发送验证邮件。'
          : '暂时无法完成验证，请检查网络后重试。')
      })
    return () => { mounted.current = false }
  }, [])

  return <main className="auth-page"><header className="auth-header"><Brand onClick={onGoLogin} /><span className="auth-beta-badge">邮箱验证</span></header><section className="auth-panel auth-verification-panel" aria-live="polite"><span className="auth-verification-icon">{error ? <CircleAlert size={28} /> : <ShieldCheck size={28} />}</span><p className="auth-eyebrow">VERIFY YOUR EMAIL</p>{error ? <><h1>验证链接暂时不可用。</h1><div className="auth-form-error" role="alert">{error}</div><p>返回登录后输入邮箱和密码；如果账号仍未验证，页面会提供重发入口。</p><button className="auth-submit" type="button" onClick={onGoLogin}>返回登录并重发<ArrowRight size={18} /></button></> : <><h1>正在确认你的邮箱…</h1><p>验证成功后会自动建立安全会话，无需再次输入密码。</p><div className="auth-verification-loading"><LoaderCircle size={20} />正在验证一次性链接</div></>}</section></main>
}
