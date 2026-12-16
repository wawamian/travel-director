import { useEffect, useState } from 'react'
import type { CSSProperties, DragEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  CalendarDays,
  Check,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  CloudRain,
  Coffee,
  Copy,
  Footprints,
  GripVertical,
  Landmark,
  Link2,
  Lock,
  MapPin,
  Maximize2,
  MessageCircle,
  Minus,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Route,
  Send,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Users,
  Utensils,
  Vote,
  WalletCards,
} from 'lucide-react'
import { members } from '../data'
import {
  applyBudgetReplan,
  applyLateReplan,
  applyRainReplan,
  getDayDuration,
  getTotalCost,
  reorderActivities,
  replaceWithAlternative,
} from '../lib/planner'
import type { Activity, ActivityKind, DayPlan } from '../types'
import type { InviteRole, TripMember, TripRole, TripVote, VoteValue } from '../api/client'
import { apiAssetUrl } from '../api/client'
import { AvatarStack, Brand, Modal } from './Ui'

interface WorkspaceProps {
  days: DayPlan[]
  setDays: (days: DayPlan[]) => void
  onBack: () => void
  onLive: () => void
  notify: (title: string, detail?: string) => void
  isReal?: boolean
  tripTitle?: string
  destination?: string
  travelerCount?: number
  budgetTotal?: number
  realMembers?: TripMember[]
  votes?: TripVote[]
  currentUserId?: string
  currentUserRole?: TripRole
  onInviteMember?: (email: string, role: InviteRole) => Promise<void>
  onRemoveMember?: (userId: string) => Promise<void>
  onVote?: (activityId: string, value: VoteValue) => Promise<void>
  saveState?: 'local' | 'saving' | 'saved' | 'error' | 'conflict'
  onRefresh?: () => void
  onRetry?: () => void
  tripStatus?: string
  tripId?: string
  tripRevision?: number
  onConfirmTrip?: () => Promise<void>
}

type ModalName = 'share' | 'tune' | 'director' | null

const kindLabels: Record<ActivityKind, string> = {
  food: '在地美食',
  sight: '城市风景',
  experience: '特色体验',
  cafe: '咖啡与休息',
  transport: '交通与移动',
  hotel: '酒店与住宿',
  other: '旅行片段',
}

const tripRoleLabels: Record<TripRole, string> = { owner: '所有者', editor: '可编辑', voter: '可投票', viewer: '只读' }
const voteOptions: { value: VoteValue; label: string }[] = [
  { value: 'must', label: '必去' },
  { value: 'like', label: '想去' },
  { value: 'neutral', label: '无所谓' },
  { value: 'dislike', label: '不想去' },
]

function KindIcon({ kind, size = 17 }: { kind: ActivityKind; size?: number }) {
  if (kind === 'food') return <Utensils size={size} />
  if (kind === 'sight') return <Landmark size={size} />
  if (kind === 'cafe') return <Coffee size={size} />
  if (kind === 'hotel') return <BedDouble size={size} />
  if (kind === 'transport') return <Route size={size} />
  return <Palette size={size} />
}

export function Workspace({
  days, setDays, onBack, onLive, notify,
  isReal = false, tripTitle, destination = '泉州', travelerCount, budgetTotal,
  realMembers = [], votes = [], currentUserId, currentUserRole,
  onInviteMember, onRemoveMember, onVote, saveState = 'local', onRefresh, onRetry, tripStatus, tripId, tripRevision, onConfirmTrip,
}: WorkspaceProps) {
  const [selectedDayId, setSelectedDayId] = useState(days[0].id)
  const [selectedActivityId, setSelectedActivityId] = useState(days[0].activities[0].id)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalName>(null)
  const [inspectorTab, setInspectorTab] = useState<'detail' | 'members'>('detail')
  const [zoom, setZoom] = useState(1)
  const [mapFilter, setMapFilter] = useState<'all' | 'food' | 'experience'>('all')
  const [mapView, setMapView] = useState<'geographic' | 'schematic'>(isReal ? 'geographic' : 'schematic')
  const [mapError, setMapError] = useState(false)
  const [pace, setPace] = useState(56)
  const [budgetPreference, setBudgetPreference] = useState(50)
  const [directorInput, setDirectorInput] = useState('')
  const [copied, setCopied] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<InviteRole>('voter')
  const [inviteSubmitting, setInviteSubmitting] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [voteSubmitting, setVoteSubmitting] = useState(false)
  const [confirmingTrip, setConfirmingTrip] = useState(false)

  const currentDay = days.find((day) => day.id === selectedDayId) ?? days[0]
  const selectedActivity = currentDay.activities.find((item) => item.id === selectedActivityId) ?? currentDay.activities[0]
  const knownActivityCost = days.reduce((sum, day) => sum + day.activities.reduce((daySum, item) => daySum + (item.costStatus === 'unknown' ? 0 : item.cost), 0), 0)
  const hasUnknownCost = days.some((day) => day.activities.some((item) => item.costStatus === 'unknown'))
  const unverifiedCount = days.reduce((sum, day) => sum + day.activities.filter((item) => item.verificationStatus !== 'verified').length, 0)
  const missingRouteCount = days.reduce((sum, day) => sum + day.activities.filter((item, index) => index > 0 && item.poiId && item.travelFromPrevious?.status !== 'verified').length, 0)
  const totalCost = isReal ? knownActivityCost : getTotalCost(days)
  const perPersonBudget = budgetTotal && travelerCount ? budgetTotal / travelerCount : 2000
  const canEdit = !isReal || currentUserRole === 'owner' || currentUserRole === 'editor'
  const canVote = !isReal || canEdit || currentUserRole === 'voter'
  const saveLabels = { local: '已保存到此浏览器', saving: '正在保存到云端…', saved: '云端已保存', error: '云端保存失败', conflict: '发现版本冲突' }
  const visibleMapActivities = currentDay.activities.filter((item) => mapFilter === 'all' || (mapFilter === 'food' ? item.kind === 'food' : item.kind !== 'food'))
  const dayIndex = days.findIndex((day) => day.id === currentDay.id)
  const geographicRequested = isReal && mapView === 'geographic'

  useEffect(() => {
    setMapView(isReal ? 'geographic' : 'schematic')
    setMapError(false)
  }, [isReal, tripId, currentDay.id])

  const updateDays = (next: DayPlan[]) => {
    if (!canEdit) {
      notify('当前账号没有编辑权限', '你仍可查看行程；需要修改时请向所有者申请编辑权限。')
      return
    }
    setDays(next)
  }

  const updateActivity = (id: string, updates: Partial<Activity>) => {
    updateDays(days.map((day) => day.id !== currentDay.id ? day : {
      ...day,
      activities: day.activities.map((item) => item.id === id ? { ...item, ...updates } : item),
    }))
  }

  const toggleSelectedVerification = () => {
    if (!selectedActivity || !canEdit) return
    if (selectedActivity.verificationStatus !== 'verified' && !selectedActivity.openingHoursText?.trim() && !selectedActivity.verificationSource?.trim()) {
      notify('请先记录核验依据', '填写营业时间或官方核验来源后，才能标记为已核实。')
      return
    }
    updateActivity(selectedActivity.id, { verificationStatus: selectedActivity.verificationStatus === 'verified' ? 'unverified' : 'verified' })
  }

  const selectDay = (day: DayPlan) => {
    setSelectedDayId(day.id)
    setSelectedActivityId(day.activities[0]?.id ?? '')
  }

  const dropActivity = (event: DragEvent, targetId: string) => {
    event.preventDefault()
    if (draggedId) {
      const next = reorderActivities(days, currentDay.id, draggedId, targetId)
      if (next !== days) {
        updateDays(next)
        notify('片段顺序已调整', '时间轴已重新衔接，锁定节点保持不动。')
      }
    }
    setDraggedId(null)
  }

  const removeActivity = (id: string) => {
    const item = currentDay.activities.find((activity) => activity.id === id)
    if (!item || item.locked) return
    updateDays(days.map((day) => day.id === currentDay.id ? { ...day, activities: day.activities.filter((activity) => activity.id !== id) } : day))
    notify('已留出一些空白', `“${item.title}”已移除，不会自动塞入新地点。`)
  }

  const addActivity = () => {
    const newItem: Activity = {
      id: `free-walk-${Date.now()}`,
      title: isReal ? '自定义旅行片段' : '金鱼巷 · 自由散步',
      kind: isReal ? 'other' : 'sight',
      time: '20:30',
      duration: 45,
      cost: 0,
      costStatus: isReal ? 'unknown' : 'estimated',
      location: isReal ? '地点待填写' : '金鱼巷及周边街巷',
      area: isReal ? destination : '古城区',
      description: isReal ? '自定义节点，请补充真实地点、时间与费用。当前内容尚未与地图 POI 关联。' : '导演补充的一段低强度自由散步，没有必须完成的打卡点，可按体力随时结束。',
      tags: isReal ? ['自定义', '待核实'] : ['自由安排', '少台阶', '可取消'],
      planB: isReal ? '尚未设置备用方案。' : '累了就直接回酒店，不影响其他已锁定安排。',
      x: 73,
      y: 29,
      locked: false,
      alternatives: [],
    }
    updateDays(days.map((day) => day.id === currentDay.id ? { ...day, activities: [...day.activities, newItem] } : day))
    setSelectedActivityId(newItem.id)
    notify('已加入一个新片段', '你可以继续修改时间、时长或将它拖到其他位置。')
  }

  const replaceActivity = (id: string) => {
    const item = currentDay.activities.find((activity) => activity.id === id)
    if (!item || item.alternatives.length === 0) return
    const previousTitle = item.title
    updateActivity(id, replaceWithAlternative(item))
    notify('已替换片段', `“${previousTitle}”仍保留在备选里，可以随时换回来。`)
  }

  const handleLate = () => {
    if (!canEdit) return
    const result = applyLateReplan(days, currentDay.id)
    updateDays(result.days)
    setModal(null)
    notify(isReal ? '已按本地规则调整时间草稿' : '已按“起晚了”重新导演', isReal ? '未调用实时地图，保存前请检查交通、营业时间与锁定节点。' : result.removedTitle ? `保留锁定项，移除了“${result.removedTitle}”，其余片段顺延。` : '锁定项保持不变，其余片段已顺延。')
  }

  const handleRain = () => {
    if (!canEdit) return
    if (isReal) {
      setModal(null)
      notify('尚未启用实时雨天重排', '当前没有可靠的天气与室内信息，行程未被自动修改。')
      return
    }
    updateDays(applyRainReplan(days, currentDay.id))
    setModal(null)
    notify('雨天预案已启用', '户外停留已缩短，并优先替换为同区域室内体验。')
  }

  const handleBudget = () => {
    if (!canEdit) return
    const result = applyBudgetReplan(days)
    updateDays(result.days)
    setModal(null)
    if (isReal && result.saved === 0) notify('未自动降低费用', '真实价格或备选地点信息不足，行程没有被强行替换。')
    else notify(result.saved > 0 ? `每人可少花 ¥${result.saved}` : '当前已较节省', result.saved > 0 ? '保留了所有锁定体验，只替换高价且可替代的节点。' : '没有强行替换锁定项目或独特体验。')
  }

  const applyTuning = () => {
    if (!canEdit) return
    let next = days
    if (pace <= 35) {
      next = next.map((day) => day.id !== currentDay.id ? day : {
        ...day,
        activities: day.activities.filter((item, index) => index === 0 || item.kind !== 'cafe' || item.locked),
      })
    }
    if (budgetPreference <= 35) next = applyBudgetReplan(next).days
    updateDays(next)
    setModal(null)
    notify(isReal ? '已应用本地节奏规则' : '旅行节奏已更新', isReal ? '这是一份本地规则调整，不代表已核验实时路线或营业信息。' : pace <= 35 ? '减少可取消节点，并留出了更多无安排时间。' : pace >= 80 ? '已切换为尽兴节奏，可在每天末尾继续添加片段。' : '保持丰富与休息之间的平衡。')
  }

  const copyShareLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}#shared-trip-demo`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      notify('协作链接已复制', '朋友打开演示链接即可查看旅程；真实权限需后端接入。')
    } catch {
      notify('链接已生成', url)
    }
  }

  const submitInvite = async () => {
    if (!onInviteMember || inviteSubmitting) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
      setInviteError('请输入有效的已注册邮箱。')
      return
    }
    setInviteSubmitting(true)
    setInviteError(null)
    try {
      await onInviteMember(inviteEmail.trim(), inviteRole)
      setInviteEmail('')
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : '邀请失败，请稍后重试。')
    } finally {
      setInviteSubmitting(false)
    }
  }

  const submitVote = async (value: VoteValue) => {
    if (!selectedActivity || !onVote || voteSubmitting) return
    setVoteSubmitting(true)
    try {
      await onVote(selectedActivity.id, value)
    } catch (error) {
      notify('投票未保存', error instanceof Error ? error.message : '请稍后重试。')
    } finally {
      setVoteSubmitting(false)
    }
  }

  const removeCollaborator = async (member: TripMember) => {
    if (!onRemoveMember || !window.confirm(`确定移除成员 ${member.displayName} 吗？`)) return
    try {
      await onRemoveMember(member.userId)
    } catch (error) {
      notify('未能移除成员', error instanceof Error ? error.message : '请稍后重试。')
    }
  }

  const confirmTrip = async () => {
    if (!onConfirmTrip || confirmingTrip) return
    if (unverifiedCount > 0 || missingRouteCount > 0) {
      notify('仍有节点待核验', `${unverifiedCount} 个营业/预约核验、${missingRouteCount} 段路线尚未完成，暂不能确认行程。`)
      return
    }
    setConfirmingTrip(true)
    try {
      await onConfirmTrip()
    } catch (error) {
      notify('暂时无法确认行程', error instanceof Error ? error.message : '请稍后重试。')
    } finally {
      setConfirmingTrip(false)
    }
  }

  const submitDirectorRequest = () => {
    if (!directorInput.trim()) return
    if (directorInput.includes('雨')) handleRain()
    else if (directorInput.includes('晚') || directorInput.includes('累')) handleLate()
    else if (directorInput.includes('贵') || directorInput.includes('预算')) handleBudget()
    else {
      setModal(null)
      notify('导演已收到你的想法', `“${directorInput}”将在接入规划服务后参与实时重排。`)
      setDirectorInput('')
    }
  }

  return (
    <div className="workspace-page">
      <header className="workspace-header">
        <div className="workspace-brand-area"><Brand compact onClick={onBack} /><span className="header-divider" /><button className="workspace-back" onClick={onBack}><ArrowLeft size={15} />方案列表</button></div>
        <div className="workspace-trip-title"><span>{tripTitle ?? '泉州 · 三日慢游'}</span>{isReal && <span className="ai-content-badge">AI 辅助生成 · 请核验</span>}<span className={`saved-status save-${saveState}`}>{saveState === 'saving' ? <RefreshCw size={12} /> : <Check size={12} />}{saveLabels[saveState]}</span>{saveState === 'error' && onRetry && <button className="sync-retry" onClick={onRetry}>重试保存</button>}{saveState === 'conflict' && onRefresh && <button className="sync-retry" onClick={() => { if (window.confirm('加载云端版本会放弃当前未保存的本地修改，是否继续？')) onRefresh() }}>加载云端版本</button>}</div>
        <div className="workspace-actions">{isReal && tripStatus !== 'confirmed' && <button className="secondary-button compact-button confirm-trip-button" disabled={!canEdit || confirmingTrip || saveState === 'saving'} onClick={() => void confirmTrip()}>{confirmingTrip ? '确认中…' : unverifiedCount + missingRouteCount > 0 ? `待核验 ${unverifiedCount + missingRouteCount} 项` : '确认行程'}</button>}{isReal && tripStatus === 'confirmed' && <span className="trip-confirmed-badge"><Check size={13} />已确认</span>}<button className="secondary-button compact-button" aria-label="分享协作" onClick={() => setModal('share')}><Share2 size={15} /><span>分享协作</span></button><button className="primary-button compact-button" aria-label="进入执行模式" onClick={onLive}><Play size={15} fill="currentColor" /><span>进入执行模式</span></button></div>
      </header>

      <section className="trip-command-bar">
        <div className="day-tabs" role="tablist" aria-label="旅行日期">
          {days.map((day) => <button role="tab" aria-selected={day.id === currentDay.id} className={day.id === currentDay.id ? 'active' : ''} key={day.id} onClick={() => selectDay(day)}><small>{day.label}</small><strong>{day.date}</strong><span>{day.weekday}</span></button>)}
        </div>
        <div className="trip-command-summary">
          <div className="summary-people">{isReal ? <div className="real-member-avatars">{realMembers.slice(0, 3).map((member, index) => <span className="avatar" key={member.userId} title={`${member.displayName} · ${member.role}`} style={{ background: ['#173f35', '#d17651', '#758b78'][index % 3] }}>{member.displayName.slice(0, 1)}</span>)}</div> : <AvatarStack />}<button onClick={() => isReal ? setModal('share') : setInspectorTab('members')} aria-label="查看或邀请协作成员"><Plus size={14} /></button></div>
          <div className="summary-metric"><CircleDollarSign size={16} /><span><small>{isReal ? '已知费用' : '预计花费'}{isReal && hasUnknownCost ? ' · 有待核实项' : ''}</small><strong className={totalCost > perPersonBudget ? 'over-budget' : ''}>¥{totalCost.toLocaleString()} <em>/ 人</em></strong></span></div>
          <div className="summary-metric walking-summary"><Footprints size={16} /><span><small>今日步行</small><strong>{isReal ? '待计算' : `${dayIndex === 0 ? '6.2' : dayIndex === 1 ? '7.1' : '4.3'} km`}</strong></span></div>
          <button className="tune-button" disabled={!canEdit} onClick={() => setModal('tune')}><SlidersHorizontal size={16} />调整节奏<ChevronDown size={13} /></button>
        </div>
      </section>

      <main className="director-workspace">
        <aside className="itinerary-panel">
          <div className="panel-heading"><div><p>{currentDay.theme}</p><span>{currentDay.activities.length} 个片段 · 纯体验约 {Math.round(getDayDuration(currentDay) / 60 * 10) / 10} 小时</span></div><button className="icon-button" disabled={!canEdit} onClick={addActivity} aria-label="添加旅行片段"><Plus size={18} /></button></div>
          <div className="itinerary-list">
            {currentDay.activities.map((item, index) => (
              <div className="itinerary-item-wrap" key={item.id}>
                <div className="timeline-time"><strong>{item.time}</strong><span>{index === 0 ? '开始' : `+${item.duration}m`}</span></div>
                <div className="timeline-rail"><span className={`timeline-dot kind-${item.kind}`} /><span className="timeline-line" /></div>
                <article
                  className={`itinerary-card kind-${item.kind} ${selectedActivity?.id === item.id ? 'selected' : ''} ${item.locked ? 'locked' : ''}`}
                  onClick={() => setSelectedActivityId(item.id)}
                  draggable={!item.locked && canEdit}
                  onDragStart={() => setDraggedId(item.id)}
                  onDragEnd={() => setDraggedId(null)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => dropActivity(event, item.id)}
                >
                  <div className="itinerary-card-top"><span className="activity-kind"><KindIcon kind={item.kind} size={14} />{kindLabels[item.kind]}</span>{item.locked ? <Lock size={13} className="lock-indicator" /> : <GripVertical size={16} className="drag-indicator" />}</div>
                  <h3>{item.title}</h3>
                  <p><MapPin size={12} />{item.location}</p>
                  {isReal && item.travelFromPrevious?.status === 'verified' && <p className="itinerary-travel"><Footprints size={12} />步行约 {Math.max(1, Math.ceil(item.travelFromPrevious.durationSeconds / 60))} 分钟 · {item.travelFromPrevious.distanceMeters >= 1000 ? `${(item.travelFromPrevious.distanceMeters / 1000).toFixed(1)} km` : `${item.travelFromPrevious.distanceMeters} m`}</p>}
                  <div className="itinerary-card-bottom"><span><Clock3 size={12} />{item.duration} 分钟</span><span>{item.costStatus === 'unknown' ? '费用待核实' : item.cost === 0 ? '免费' : `¥${item.cost} / 人`}</span>{index === 0 && <span className="gentle-start"><Sun size={12} />不早起</span>}</div>
                </article>
              </div>
            ))}
            {currentDay.activities.length < 6 && <button className="add-stop-button" disabled={!canEdit} onClick={addActivity}><Plus size={16} />给这一天加一个片段<span>或留点空白也很好</span></button>}
          </div>
        </aside>

        <section className="map-panel" aria-label="泉州行程示意图">
          <div className="map-topbar"><span className="map-demo-label">{geographicRequested ? '高德地理地图 · 真实 POI 点位' : isReal ? '点位相对位置示意 · 不代表实际地理距离' : '路线示意图 · 非实时地图'}</span><div className="map-topbar-controls">{isReal && <div className="map-view-toggle"><button className={mapView === 'geographic' ? 'active' : ''} onClick={() => { setMapView('geographic'); setMapError(false) }}>地理地图</button><button className={mapView === 'schematic' ? 'active' : ''} onClick={() => setMapView('schematic')}>编辑示意</button></div>}{!geographicRequested && <div className="map-filter-group"><button className={`map-filter ${mapFilter === 'all' ? 'active' : ''}`} aria-pressed={mapFilter === 'all'} onClick={() => setMapFilter('all')}>全部</button><button className={`map-filter ${mapFilter === 'food' ? 'active' : ''}`} aria-pressed={mapFilter === 'food'} onClick={() => setMapFilter('food')}>餐饮</button><button className={`map-filter ${mapFilter === 'experience' ? 'active' : ''}`} aria-pressed={mapFilter === 'experience'} onClick={() => setMapFilter('experience')}>体验</button></div>}</div></div>
          <div className="map-canvas">
            {geographicRequested ? <div className="geographic-map">{mapError || !tripId ? <div className="map-unavailable"><MapPin size={28} /><strong>地理地图暂不可用</strong><p>可能是地图服务未配置、当天没有有效坐标或上游暂时失败。你仍可使用编辑示意。</p><button onClick={() => { setMapView('schematic'); setMapError(false) }}>切换编辑示意</button></div> : <img key={`${currentDay.id}-${tripRevision ?? 0}`} src={apiAssetUrl(`/api/trips/${encodeURIComponent(tripId)}/map.png?dayId=${encodeURIComponent(currentDay.id)}&revision=${tripRevision ?? 0}`)} crossOrigin="use-credentials" alt={`${currentDay.label}真实 POI 地理地图`} onError={() => setMapError(true)} />}<span className="geographic-map-credit">地理地图由地图服务提供 · 编辑节点请使用左侧时间轴</span></div> : <div className="map-canvas-inner" style={{ transform: `scale(${zoom})` }}>
              <svg className="map-art" viewBox="0 0 800 650" preserveAspectRatio="none" aria-hidden="true">
                <rect width="800" height="650" fill="#e9e9df" />
                <path d="M-40 505C147 434 222 473 345 513c122 40 234 53 498-30" fill="none" stroke="#c2d9d7" strokeWidth="66" />
                <path d="M-40 505C147 434 222 473 345 513c122 40 234 53 498-30" fill="none" stroke="#edf4f1" strokeWidth="3" strokeDasharray="8 12" />
                <g fill="none" stroke="#f9f8f2" strokeWidth="13">
                  <path d="M-50 192L855 409" /><path d="M86-30L228 692" /><path d="M420-20L378 675" /><path d="M648-20L524 680" />
                  <path d="M-20 330L818 111" /><path d="M-20 80L828 290" /><path d="M-50 608L828 358" />
                </g>
                <g fill="none" stroke="#d4d6cc" strokeWidth="1.5" strokeDasharray="4 5">
                  <path d="M-50 192L855 409" /><path d="M86-30L228 692" /><path d="M420-20L378 675" /><path d="M648-20L524 680" />
                  <path d="M-20 330L818 111" /><path d="M-20 80L828 290" /><path d="M-50 608L828 358" />
                </g>
                <g fill="#dfe4d6" opacity=".8"><rect x="270" y="205" width="82" height="58" rx="8" /><rect x="486" y="370" width="104" height="67" rx="9" /><rect x="97" y="332" width="95" height="63" rx="9" /><circle cx="634" cy="172" r="63" /></g>
                <g fill="#8b9386" fontSize="14" fontFamily="sans-serif"><text x="272" y="184">开元寺</text><text x="478" y="98">东街</text><text x="595" y="172">释雅山公园</text><text x="103" y="320">西街</text><text x="517" y="469">涂门街</text><text x="315" y="555" fill="#7a9c9b" fontSize="17">晋江</text><text x="335" y="319" fill="#b0b3a9" fontSize="24" letterSpacing="6">鲤 城 区</text></g>
              </svg>
              <svg className="route-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polyline points={visibleMapActivities.map((item) => `${item.x},${item.y}`).join(' ')} fill="none" stroke="#ef8354" strokeWidth=".65" strokeDasharray="1.5 1" vectorEffect="non-scaling-stroke" />
              </svg>
              {visibleMapActivities.map((item, index) => (
                <button key={item.id} className={`map-marker kind-${item.kind} ${selectedActivity?.id === item.id ? 'selected' : ''}`} style={{ left: `${item.x}%`, top: `${item.y}%` }} onClick={() => setSelectedActivityId(item.id)} aria-label={`${index + 1}. ${item.title}`}>
                  <span>{index + 1}</span><div className="marker-label"><small>{item.time}</small><strong>{item.title}</strong></div>
                </button>
              ))}
            </div>}
            {!geographicRequested && <><div className="map-controls"><button onClick={() => setZoom(Math.min(1.4, zoom + 0.1))} aria-label="放大地图"><Plus size={18} /></button><button onClick={() => setZoom(Math.max(0.9, zoom - 0.1))} aria-label="缩小地图"><Minus size={18} /></button><button onClick={() => setZoom(1)} aria-label="重置地图缩放"><Maximize2 size={16} /></button></div>
            <div className="map-weather"><Sun size={17} /><span><strong>{isReal ? '待核实' : '22°C'}</strong><small>{isReal ? '天气服务尚未接入' : '晴 · 适合散步'}</small></span></div>
            <div className="map-legend"><span><i className="legend-food" />美食</span><span><i className="legend-sight" />风景</span><span><i className="legend-experience" />体验</span></div></>}
          </div>
          <div className="disruption-bar"><div className="disruption-title"><span><Sparkles size={15} /></span><div><strong>计划有变？</strong><small>锁定重要的事，其他交给导演</small></div></div><div className="disruption-actions"><button disabled={!canEdit} onClick={handleLate}><BedDouble size={15} />起晚了</button><button disabled={!canEdit} onClick={handleRain}><CloudRain size={15} />{isReal ? '雨天处理' : '下雨了'}</button><button disabled={!canEdit} onClick={handleBudget}><WalletCards size={15} />想省钱</button><button className="director-chat-button" disabled={!canEdit} onClick={() => setModal('director')}><MessageCircle size={15} />告诉导演</button></div></div>
        </section>

        <aside className="inspector-panel">
          <div className="inspector-tabs"><button className={inspectorTab === 'detail' ? 'active' : ''} onClick={() => setInspectorTab('detail')}>片段详情</button><button className={inspectorTab === 'members' ? 'active' : ''} onClick={() => setInspectorTab('members')}>{isReal ? '协作成员' : '成员偏好'}<span>{isReal ? realMembers.length : 3}</span></button></div>
          {inspectorTab === 'members' ? (
            isReal ? <div className="members-panel real-members-panel">
              <div className="member-match"><span>{realMembers.length}</span><div><strong>云端协作成员</strong><p>权限由服务端校验，修改通过版本号同步</p></div></div>
              {realMembers.map((member, index) => <article className="member-card" key={member.userId}><header><span className="avatar" style={{ background: ['#173f35', '#d17651', '#758b78'][index % 3] }}>{member.displayName.slice(0, 1)}</span><div><strong>{member.displayName}</strong><small>{tripRoleLabels[member.role]}</small></div><Check size={15} /></header><p>{member.email}</p><dl><div><dt>权限</dt><dd>{tripRoleLabels[member.role]}</dd></div><div><dt>加入</dt><dd>{new Date(member.joinedAt).toLocaleDateString('zh-CN')}</dd></div></dl>{onRemoveMember && member.role !== 'owner' && (currentUserRole === 'owner' || currentUserRole === 'editor') && <button className="member-remove" onClick={() => void removeCollaborator(member)}>移除成员</button>}</article>)}
              {selectedActivity && canVote && onVote && <div className="real-vote-box"><strong>你对“{selectedActivity.title}”的态度</strong><div>{voteOptions.map((option) => <button key={option.value} disabled={voteSubmitting} className={votes.some((vote) => vote.activityId === selectedActivity.id && vote.userId === currentUserId && vote.value === option.value) ? 'active' : ''} onClick={() => void submitVote(option.value)}>{option.label}</button>)}</div></div>}
              <button className="secondary-button full-width" onClick={() => setModal('share')}><Users size={16} />查看或邀请成员</button>
            </div> : <div className="members-panel">
              <div className="member-match"><span>92<small>%</small></span><div><strong>本日偏好契合度</strong><p>所有必去项都已保留</p></div></div>
              {members.map((member) => <article className="member-card" key={member.id}><header><span className="avatar" style={{ background: member.color }}>{member.initials}</span><div><strong>{member.name}</strong><small>{member.role}</small></div><Check size={15} /></header><p>{member.preference}</p><dl><div><dt>必去</dt><dd>{member.must}</dd></div><div><dt>避免</dt><dd>{member.avoid}</dd></div><div><dt>预算</dt><dd>¥{member.budget} 内</dd></div></dl></article>)}
              <button className="secondary-button full-width" onClick={() => notify('分歧检查完成', '当前方案已满足 3 位成员的核心需求，没有新的时间冲突。')}><Vote size={16} />重新检查分歧</button>
            </div>
          ) : selectedActivity ? (
            <div className="activity-inspector">
              <div className={`inspector-visual kind-${selectedActivity.kind}`}><KindIcon kind={selectedActivity.kind} size={32} /><span>{kindLabels[selectedActivity.kind]}</span><small>{isReal ? destination : 'QUANZHOU'} · DAY {dayIndex + 1}</small><div className="inspector-visual-lines" /></div>
              <div className="inspector-content"><span className="inspector-eyebrow">SCENE {String(currentDay.activities.findIndex((item) => item.id === selectedActivity.id) + 1).padStart(2, '0')}</span><h2>{selectedActivity.title}</h2>{isReal && <div className="real-node-editor"><label>片段名称<input disabled={!canEdit} value={selectedActivity.title} onChange={(event) => updateActivity(selectedActivity.id, { title: event.target.value })} /></label><label>地点 / 地址<input disabled={!canEdit} value={selectedActivity.location} onChange={(event) => updateActivity(selectedActivity.id, { location: event.target.value })} /></label></div>}<p className="inspector-description">{selectedActivity.description}</p><div className="activity-tags">{selectedActivity.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>{isReal && <div className={`verification-box ${selectedActivity.verificationStatus === 'verified' ? 'verified' : ''}`}><strong>{selectedActivity.verificationStatus === 'verified' ? '已完成人工核验' : '营业与预约信息待核验'}</strong><label>营业时间<input disabled={!canEdit} value={selectedActivity.openingHoursText ?? ''} placeholder="按官方信息填写，未知时不要猜测" onChange={(event) => updateActivity(selectedActivity.id, { openingHoursText: event.target.value, verificationStatus: 'unverified' })} /></label><label>核验来源<input disabled={!canEdit} value={selectedActivity.verificationSource ?? ''} placeholder="官方网站、电话或现场核实记录" onChange={(event) => updateActivity(selectedActivity.id, { verificationSource: event.target.value, verificationStatus: 'unverified' })} /></label><button disabled={!canEdit} onClick={toggleSelectedVerification}>{selectedActivity.verificationStatus === 'verified' ? '重新标记为待核验' : '我已核实这些信息'}</button></div>}<div className="inspector-fields"><label><span><Clock3 size={14} />开始时间</span><input type="time" disabled={!canEdit} value={selectedActivity.time} onChange={(event) => updateActivity(selectedActivity.id, { time: event.target.value })} /></label><label><span><Route size={14} />停留时长</span><select disabled={!canEdit} value={selectedActivity.duration} onChange={(event) => updateActivity(selectedActivity.id, { duration: Number(event.target.value) })}><option value="45">45 分钟</option><option value="60">1 小时</option><option value="70">1 小时 10 分</option><option value="75">1 小时 15 分</option><option value="90">1.5 小时</option><option value="100">1 小时 40 分</option><option value="120">2 小时</option></select></label><label><span><CircleDollarSign size={14} />人均费用</span><div className="cost-input"><span>¥</span><input type="number" min="0" disabled={!canEdit} value={selectedActivity.costStatus === 'unknown' ? '' : selectedActivity.cost} placeholder="待核实" onChange={(event) => updateActivity(selectedActivity.id, { cost: Math.max(0, Number(event.target.value)), costStatus: 'estimated' })} /></div></label><label><span><MapPin size={14} />所在区域</span><div className="static-field">{selectedActivity.area}</div></label></div>
                {selectedActivity.reservation && <div className="reservation-note"><CalendarDays size={15} /><span>{selectedActivity.reservation}</span></div>}
                <button className={`lock-button ${selectedActivity.locked ? 'is-locked' : ''}`} disabled={!canEdit} onClick={() => updateActivity(selectedActivity.id, { locked: !selectedActivity.locked })}>{selectedActivity.locked ? <Lock size={16} /> : <Unlock size={16} />}<span><strong>{selectedActivity.locked ? '已锁定这个片段' : '锁定这个片段'}</strong><small>{selectedActivity.locked ? '智能重排时会保留它' : '锁定后，重排不会改变它'}</small></span><span className="switch"><i /></span></button>
                <div className="plan-b-box"><div><ShieldCheck size={16} /><strong>PLAN B</strong></div><p>{selectedActivity.planB}</p></div>
                <div className="inspector-actions"><button className="secondary-button" disabled={!canEdit || selectedActivity.alternatives.length === 0} onClick={() => replaceActivity(selectedActivity.id)}><RefreshCw size={15} />{selectedActivity.alternatives.length ? '换一个选择' : '暂无同类替换'}</button><button className="danger-button" disabled={!canEdit || selectedActivity.locked} onClick={() => removeActivity(selectedActivity.id)} aria-label="删除这个片段"><Trash2 size={16} /></button></div>
              </div>
            </div>
          ) : <div className="empty-inspector">选择一个片段查看详情</div>}
        </aside>
      </main>
      <footer className="workspace-statusbar"><span><span className="status-dot" />{isReal ? saveLabels[saveState] : '所有改动已保存在此浏览器'}</span><span>{isReal ? `当前权限：${currentUserRole ? tripRoleLabels[currentUserRole] : '成员'} · 地图为路线示意，地点坐标来自真实 POI` : '提示：拖动未锁定卡片可调整顺序，点击地图标记可定位片段。'}</span><button onClick={onLive}>切换到手机执行视图<ArrowRight size={13} /></button></footer>

      {modal === 'share' && isReal && <Modal title="邀请成员，一起导演" onClose={() => setModal(null)} className="share-modal"><div className="share-trip-summary"><span className="share-icon"><Users size={24} /></span><div><strong>{tripTitle ?? `${destination}旅行`}</strong><p>{realMembers.length} 位成员 · 成员必须登录并按权限访问</p></div></div><div className="share-members">{realMembers.map((member, index) => <div key={member.userId}><span className="avatar" style={{ background: ['#173f35', '#d17651', '#758b78'][index % 3] }}>{member.displayName.slice(0, 1)}</span><span>{member.displayName}</span><small>{tripRoleLabels[member.role]}</small><Check size={14} /></div>)}</div>{canEdit && onInviteMember ? <form className="real-invite-form" onSubmit={(event) => { event.preventDefault(); void submitInvite() }}><label>已注册成员的邮箱<input type="email" value={inviteEmail} onChange={(event) => { setInviteEmail(event.target.value); setInviteError(null) }} placeholder="name@example.com" disabled={inviteSubmitting} /></label><label>协作权限<select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as InviteRole)} disabled={inviteSubmitting}><option value="voter">可投票</option><option value="editor">可编辑</option><option value="viewer">只读</option></select></label>{inviteError && <p role="alert">{inviteError}</p>}<button className="primary-button full-width" type="submit" disabled={inviteSubmitting}>{inviteSubmitting ? '正在邀请…' : '邀请成员'}<ArrowRight size={16} /></button></form> : <p className="prototype-disclaimer">你当前可以查看成员。只有所有者和编辑者可以邀请新成员。</p>}<p className="prototype-disclaimer">正式协作不创建匿名公开链接。被邀请者需要先使用邮箱注册，访问权限由服务端验证。</p></Modal>}

      {modal === 'share' && !isReal && <Modal title="邀请朋友，一起导演" onClose={() => setModal(null)} className="share-modal"><div className="share-trip-summary"><span className="share-icon"><Users size={24} /></span><div><strong>泉州 · 三日慢游</strong><p>3 位成员 · 3 天 2 晚 · 所有核心偏好已满足</p></div></div><div className="share-members">{members.map((member) => <div key={member.id}><span className="avatar" style={{ background: member.color }}>{member.initials}</span><span>{member.name}</span><small>{member.role}</small><Check size={14} /></div>)}</div><label className="share-link-label"><Link2 size={15} />协作链接<span>可查看与投票</span></label><div className="share-link-box"><input readOnly value={`${window.location.origin}${window.location.pathname}#shared-trip-demo`} /><button onClick={copyShareLink}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button></div><p className="prototype-disclaimer">原型提示：当前协作链接仅用于展示。正式产品需要通过后端鉴权控制查看、编辑与投票权限。</p><button className="primary-button full-width" onClick={() => { setModal(null); setInspectorTab('members') }}>查看大家的偏好<ArrowRight size={16} /></button></Modal>}

      {modal === 'tune' && <Modal title="这趟旅行，想怎么导？" onClose={() => setModal(null)} className="tune-modal"><p className="modal-intro">不需要重写需求。拖动滑杆，导演会保留必去项，并调整其他片段。</p><div className="tuning-control"><div><span>行程节奏</span><strong>{pace <= 35 ? '松弛' : pace >= 80 ? '尽兴' : '均衡'}</strong></div><input type="range" min="0" max="100" value={pace} onChange={(event) => setPace(Number(event.target.value))} style={{ '--range-progress': `${pace}%` } as CSSProperties} /><div className="range-labels"><span>留白更多</span><span>体验更多</span></div></div><div className="tuning-control"><div><span>预算倾向</span><strong>{budgetPreference <= 35 ? '尽量节省' : budgetPreference >= 80 ? '舒适优先' : '合理分配'}</strong></div><input type="range" min="0" max="100" value={budgetPreference} onChange={(event) => setBudgetPreference(Number(event.target.value))} style={{ '--range-progress': `${budgetPreference}%` } as CSSProperties} /><div className="range-labels"><span>能省则省</span><span>体验优先</span></div></div><div className="tuning-summary"><Sparkles size={17} /><p>{pace <= 35 ? '将移除今天可取消的咖啡休息节点，不自动补入新地点。' : '保留现有核心体验与合理休息，不改变已锁定节点。'}{budgetPreference <= 35 ? ' 同时寻找可替代的付费节点，降低费用。' : ''}</p></div><button className="primary-button full-width" onClick={applyTuning}>应用调整<ArrowRight size={16} /></button></Modal>}

      {modal === 'director' && <Modal title="告诉导演，现在怎么了？" onClose={() => setModal(null)} className="director-modal"><p className="modal-intro">说人话就好。导演会保留预约、返程和其他锁定事项。</p><div className="director-suggestions"><button onClick={handleLate}><BedDouble size={17} />我们起晚了，今天别太赶</button><button onClick={handleRain}><CloudRain size={17} />外面下雨了，多安排室内</button><button onClick={handleBudget}><WalletCards size={17} />预算超了，但别牺牲核心体验</button></div><div className="director-input"><textarea autoFocus rows={3} placeholder="例如：我们有点累，下午想少去一个地方，但晚餐不变…" value={directorInput} onChange={(event) => setDirectorInput(event.target.value)} /><button onClick={submitDirectorRequest} disabled={!directorInput.trim()} aria-label="发送给导演"><Send size={18} /></button></div><div className="director-protects"><Lock size={14} />本次重排会保护 {days.reduce((total, day) => total + day.activities.filter((item) => item.locked).length, 0)} 个已锁定片段</div></Modal>}
    </div>
  )
}
