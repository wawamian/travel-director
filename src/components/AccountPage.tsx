import { useState } from 'react'
import { ArrowLeft, Download, LoaderCircle, ShieldAlert, UserRound } from 'lucide-react'
import { ApiError, apiClient } from '../api/client'
import type { User } from '../api/client'
import { downloadJson } from '../api/download'
import { Brand } from './Ui'

interface AccountPageProps {
  user: User
  onBack: () => void
  onDeleted: () => void
}

export function AccountPage({ user, onBack, onDeleted }: AccountPageProps) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [exported, setExported] = useState(false)

  const exportData = async () => {
    if (busy) return
    setBusy('export')
    setError(null)
    try {
      const data = await apiClient.exportAccount()
      downloadJson(data, `travel-director-account-${new Date().toISOString().slice(0, 10)}.json`)
      setExported(true)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : '导出失败，请稍后重试。')
    } finally {
      setBusy(null)
    }
  }

  const deleteAccount = async () => {
    if (busy) return
    setError(null)
    if (confirmation !== 'DELETE ACCOUNT') return setError('请输入 DELETE ACCOUNT 以确认注销。')
    if (!password) return setError('请输入当前密码。')
    if (!window.confirm('最后确认：注销会删除你的账号、你拥有的行程，以及其他成员对这些行程的访问权限。此操作不能撤销。')) return
    setBusy('delete')
    try {
      await apiClient.deleteAccount(password)
      onDeleted()
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === 'INVALID_CREDENTIALS' ? '当前密码不正确。' : '注销失败，请稍后重试。')
    } finally {
      setBusy(null)
    }
  }

  return <main className="account-page"><header className="trip-list-header"><Brand onClick={onBack} /><button className="back-link" onClick={onBack}><ArrowLeft size={16} />返回我的旅程</button></header><div className="account-content"><section className="account-card"><span className="account-icon"><UserRound size={24} /></span><p className="eyebrow">ACCOUNT & DATA</p><h1>账号与数据</h1><dl><div><dt>显示名称</dt><dd>{user.displayName}</dd></div><div><dt>邮箱</dt><dd>{user.email}</dd></div><div><dt>邮箱状态</dt><dd>已验证</dd></div></dl></section><section className="account-card"><h2>导出我的数据</h2><p>下载账号资料、你拥有或加入的行程、自己的投票与执行进度。文件不包含密码哈希、会话令牌或其他成员邮箱。</p><button className="secondary-button" disabled={Boolean(busy)} onClick={() => void exportData()}>{busy === 'export' ? <LoaderCircle size={16} /> : <Download size={16} />}{busy === 'export' ? '正在导出…' : exported ? '再次导出 JSON' : '导出 JSON'}</button></section><section className="account-card account-danger-zone"><h2><ShieldAlert size={19} />注销账号</h2><p>注销会删除你的账号、你拥有的所有行程，以及你在其他行程中的投票和进度。其他成员将失去对你所拥有行程的访问权限。备份中的数据按保留周期清除。</p><label>当前密码<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label><label>输入 DELETE ACCOUNT 确认<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" /></label>{error && <div className="auth-form-error" role="alert">{error}</div>}<button className="account-delete-button" disabled={Boolean(busy)} onClick={() => void deleteAccount()}>{busy === 'delete' ? '正在注销…' : '永久注销账号'}</button></section></div></main>
}
