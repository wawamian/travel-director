import { useEffect, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Compass,
  LoaderCircle,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  UserRound,
} from 'lucide-react'
import { ApiError, apiClient } from '../api/client'
import type { TripBrief, TripSummary, User } from '../api/client'
import { Brand } from './Ui'

export interface TripListPageProps {
  user: User
  onLogout: () => void | Promise<void>
  onOpenTrip: (id: string) => void
  onCreateTrip: (brief?: TripBrief) => void | Promise<void>
  onContinueDemo?: () => void
  onOpenAccountSettings?: () => void
  onExportTrip?: (id: string) => void | Promise<void>
  onDeleteTrip?: (id: string) => void | Promise<void>
}

const statusLabels: Record<string, string> = {
  draft: '草稿',
  planning: '规划中',
  confirmed: '已确认',
  ongoing: '旅行中',
  completed: '已完成',
  archived: '已归档',
}

const updatedAtFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
})

function updatedAtLabel(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return `更新于 ${value}`
  return `更新于 ${updatedAtFormatter.format(date)}`
}

function actionErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

export function TripListPage({
  user,
  onLogout,
  onOpenTrip,
  onCreateTrip,
  onContinueDemo,
  onOpenAccountSettings,
  onExportTrip,
  onDeleteTrip,
}: TripListPageProps) {
  const [trips, setTrips] = useState<TripSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadIndex, setReloadIndex] = useState(0)
  const [creating, setCreating] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setLoading(true)
    setLoadError(null)

    apiClient.listTrips({ signal: controller.signal })
      .then((result) => {
        if (!active) return
        setTrips(Array.isArray(result.trips) ? result.trips : [])
      })
      .catch((error: unknown) => {
        if (!active || (error instanceof ApiError && error.code === 'ABORTED')) return
        setLoadError(actionErrorMessage(error, '行程加载失败，请稍后重试。'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [user.id, reloadIndex])

  const createTrip = async () => {
    if (creating || loggingOut) return
    setCreating(true)
    setActionError(null)
    try {
      await onCreateTrip()
    } catch (error) {
      setActionError(actionErrorMessage(error, '暂时无法新建行程，请稍后重试。'))
    } finally {
      setCreating(false)
    }
  }

  const logout = async () => {
    if (loggingOut || creating) return
    setLoggingOut(true)
    setActionError(null)
    try {
      await onLogout()
    } catch (error) {
      setActionError(actionErrorMessage(error, '登出失败，请稍后重试。'))
    } finally {
      setLoggingOut(false)
    }
  }

  const deleteTrip = async (id: string) => {
    if (!onDeleteTrip || deletingId) return
    if (!window.confirm('确定永久删除这趟旅行吗？只有所有者可以删除；所有成员的访问、投票和进度都会被删除，且无法撤销。')) return
    setDeletingId(id)
    setActionError(null)
    try {
      await onDeleteTrip(id)
      setTrips((items) => items.filter((item) => item.id !== id))
    } catch (error) {
      setActionError(actionErrorMessage(error, '删除失败，请稍后重试。'))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <main className="trip-list-page">
      <header className="trip-list-header">
        <Brand onClick={onContinueDemo ?? (() => window.location.assign('/'))} />
        <div className="trip-list-account" aria-label="当前账号">
          <UserRound size={18} aria-hidden="true" />
          <span>
            <strong>{user.displayName}</strong>
            <small>{user.email}</small>
          </span>
          {onOpenAccountSettings && <button type="button" disabled={loggingOut || creating} onClick={onOpenAccountSettings}>账号设置</button>}
          <button type="button" disabled={loggingOut || creating} onClick={logout}>
            {loggingOut
              ? <><LoaderCircle size={17} aria-hidden="true" />正在登出…</>
              : <><LogOut size={17} aria-hidden="true" />退出登录</>}
          </button>
        </div>
      </header>

      <section className="trip-list-content" aria-labelledby="trip-list-title">
        <div className="trip-list-heading">
          <div>
            <p className="trip-list-eyebrow">MY JOURNEYS</p>
            <h1 id="trip-list-title">我的旅程</h1>
            <p>继续上一次的灵感，或为下一次出发新建一份旅行剧本。</p>
          </div>
          <button className="trip-list-create" type="button" disabled={creating || loggingOut} onClick={createTrip}>
            {creating
              ? <><LoaderCircle size={18} aria-hidden="true" />正在创建…</>
              : <><Plus size={18} aria-hidden="true" />新建旅行</>}
          </button>
        </div>

        {actionError && <div className="trip-list-action-error" role="alert">{actionError}</div>}

        {loading && (
          <div className="trip-list-loading" role="status" aria-live="polite">
            <LoaderCircle size={24} aria-hidden="true" />
            <p>正在整理你的旅程…</p>
          </div>
        )}

        {!loading && loadError && (
          <div className="trip-list-error" role="alert">
            <h2>暂时没能打开行程列表</h2>
            <p>{loadError}</p>
            <button type="button" onClick={() => setReloadIndex((index) => index + 1)}>
              <RefreshCw size={17} aria-hidden="true" />重新加载
            </button>
          </div>
        )}

        {!loading && !loadError && trips.length === 0 && (
          <div className="trip-list-empty">
            <Compass size={40} aria-hidden="true" />
            <h2>你的第一份旅行剧本，从这里开始。</h2>
            <p>告诉我们时间、预算和喜欢的人，不必先刷完所有攻略。</p>
            <button type="button" disabled={creating || loggingOut} onClick={createTrip}>
              <Plus size={18} aria-hidden="true" />创建第一趟旅行
            </button>
            {onContinueDemo && <button type="button" onClick={onContinueDemo}>先看看演示行程</button>}
          </div>
        )}

        {!loading && !loadError && trips.length > 0 && (
          <ul className="trip-list-items">
            {trips.map((trip) => (
              <li className="trip-list-item" key={trip.id}>
                <article>
                  <div className="trip-list-item-heading">
                    <span className="trip-list-status" data-status={trip.status}>
                      {statusLabels[trip.status] ?? trip.status}
                    </span>
                    <time dateTime={trip.updatedAt}>{updatedAtLabel(trip.updatedAt)}</time>
                  </div>
                  <h2>{trip.title}</h2>
                  <div className="trip-list-item-meta">
                    {trip.destination && (
                      <span><MapPin size={15} aria-hidden="true" />{trip.destination}</span>
                    )}
                    {(trip.startDate || trip.endDate) && (
                      <span>
                        <CalendarDays size={15} aria-hidden="true" />
                        {trip.startDate ?? '日期待定'} — {trip.endDate ?? '日期待定'}
                      </span>
                    )}
                  </div>
                  <div className="trip-list-item-actions"><button type="button" onClick={() => onOpenTrip(trip.id)}>打开行程<ArrowRight size={17} /></button>{onExportTrip && <button type="button" onClick={() => void onExportTrip(trip.id)}>导出</button>}{onDeleteTrip && <button type="button" className="trip-list-delete" disabled={deletingId === trip.id} onClick={() => void deleteTrip(trip.id)}>{deletingId === trip.id ? '删除中…' : '删除'}</button>}</div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
