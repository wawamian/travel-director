import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { Check, Clapperboard, X } from 'lucide-react'
import type { ToastMessage } from '../types'

export function Brand({ compact = false, onClick }: { compact?: boolean; onClick?: () => void }) {
  return (
    <button className="brand" onClick={onClick} aria-label="返回旅行导演首页">
      <span className="brand-mark" aria-hidden="true">
        <Clapperboard size={21} strokeWidth={1.8} />
      </span>
      <span className="brand-type">
        <strong>旅行导演</strong>
        {!compact && <small>TRIP DIRECTOR</small>}
      </span>
    </button>
  )
}

export function RegulatoryFooter() {
  const operator = import.meta.env.VITE_OPERATOR_NAME?.trim()
  const icp = import.meta.env.VITE_ICP_NUMBER?.trim()
  const psb = import.meta.env.VITE_PSB_NUMBER?.trim()
  const psbUrl = import.meta.env.VITE_PSB_URL?.trim()
  if (!operator && !icp && !psb) return null
  return <div className="regulatory-footer">{operator && <span>© 2026 {operator}</span>}{icp && <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">{icp}</a>}{psb && (psbUrl ? <a href={psbUrl} target="_blank" rel="noreferrer">{psb}</a> : <span>{psb}</span>)}</div>
}

export function AvatarStack({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`avatar-stack ${dark ? 'avatar-stack-dark' : ''}`} aria-label="同行成员：你、陈陈、阿周">
      <span className="avatar avatar-you">林</span>
      <span className="avatar avatar-chen">陈</span>
      <span className="avatar avatar-zhou">周</span>
    </div>
  )
}

export function Landscape({ variant = 0, className = '' }: { variant?: number; className?: string }) {
  const palettes = [
    { sky: '#dfe7dd', far: '#a9b8a6', mid: '#7e9680', sun: '#e88a62', house: '#f3ead8', roof: '#425e50' },
    { sky: '#e8e2d2', far: '#c0baa4', mid: '#8d9b85', sun: '#d67b56', house: '#f5eee1', roof: '#6e715b' },
    { sky: '#e8ded6', far: '#c6afa1', mid: '#9c7b6d', sun: '#d66543', house: '#f0dfd1', roof: '#725548' },
  ]
  const p = palettes[variant % palettes.length]
  return (
    <svg className={`landscape ${className}`} viewBox="0 0 640 390" role="img" aria-label="古城、远山与夕阳的旅行插画" preserveAspectRatio="xMidYMid slice">
      <rect width="640" height="390" fill={p.sky} />
      <circle cx="480" cy="92" r="48" fill={p.sun} />
      <path d="M0 210L105 116l77 61 88-92 113 115 87-81 170 109v162H0Z" fill={p.far} opacity=".66" />
      <path d="M0 251l100-74 70 48 86-54 105 82 108-75 171 69v143H0Z" fill={p.mid} opacity=".84" />
      <path d="M0 296c102-30 179-15 260 6 103 27 212 7 380-30v118H0Z" fill={p.house} />
      <path d="M-30 349c146-67 271-71 386-26 85 33 170 31 314-10" fill="none" stroke="#fffaf0" strokeWidth="34" opacity=".75" />
      <g transform="translate(72 199)">
        <path d="M0 63h168v85H0z" fill={p.house} />
        <path d="M-18 65L82 5l107 60-19 9-87-43-87 44Z" fill={p.roof} />
        <path d="M22 81h29v67H22zm95 0h29v67h-29z" fill={p.roof} opacity=".78" />
        <path d="M65 81h37v34H65z" fill={p.sun} opacity=".7" />
      </g>
      <g transform="translate(454 221) scale(.8)">
        <path d="M0 63h168v85H0z" fill={p.house} />
        <path d="M-18 65L82 5l107 60-19 9-87-43-87 44Z" fill={p.roof} />
        <path d="M65 81h37v67H65z" fill={p.roof} opacity=".75" />
      </g>
      <g fill={p.roof}>
        <path d="M33 307l15-67 15 67z" /><path d="M33 278l-22 39h74l-24-39z" />
        <path d="M599 302l13-59 14 59z" /><path d="M600 274l-22 37h69l-23-37z" />
      </g>
      <g fill="none" stroke={p.roof} strokeWidth="2" opacity=".55">
        <path d="M340 89q10-10 20 0 10-10 20 0" /><path d="M379 112q8-8 16 0 8-8 16 0" />
      </g>
    </svg>
  )
}

export function Modal({ title, children, onClose, className = '' }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-header">
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="关闭弹窗"><X size={19} /></button>
        </header>
        {children}
      </section>
    </div>
  )
}

export function ToastStack({ toasts }: { toasts: ToastMessage[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div className="toast" key={toast.id}>
          <span className="toast-icon"><Check size={16} /></span>
          <div><strong>{toast.title}</strong>{toast.detail && <p>{toast.detail}</p>}</div>
        </div>
      ))}
    </div>
  )
}

export function LoadingDirector({ realMode = false }: { realMode?: boolean }) {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-orbit"><Clapperboard size={28} /><span /><span /></div>
      <p className="eyebrow">YOUR TRIP IS IN THE MAKING</p>
      <h2>{realMode ? '正在用真实地点生成方案…' : '正在为你的旅行分镜…'}</h2>
      <div className="loading-steps">
        <span className="done"><Check size={14} />{realMode ? '需求已保存到云端' : '理解预算与同行偏好'}</span>
        <span className="active"><span className="mini-spinner" />{realMode ? '检索真实 POI 并调用模型' : '检查路线与时间冲突'}</span>
        <span>{realMode ? '校验地点 ID 与结构化日程' : '设计三种旅行节奏'}</span>
      </div>
      <small>{realMode ? 'AI 生成内容 · 仅使用真实候选 POI，费用未知时会明确标注' : '演示原型 · 使用本地示例数据生成'}</small>
    </div>
  )
}
