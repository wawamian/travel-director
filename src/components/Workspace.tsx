import { useState } from 'react'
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
import { AvatarStack, Brand, Modal } from './Ui'

interface WorkspaceProps {
  days: DayPlan[]
  setDays: (days: DayPlan[]) => void
  onBack: () => void
  onLive: () => void
  notify: (title: string, detail?: string) => void
}

type ModalName = 'share' | 'tune' | 'director' | null

const kindLabels: Record<ActivityKind, string> = {
  food: '在地美食',
  sight: '城市风景',
  experience: '特色体验',
  cafe: '咖啡与休息',
}

function KindIcon({ kind, size = 17 }: { kind: ActivityKind; size?: number }) {
  if (kind === 'food') return <Utensils size={size} />
  if (kind === 'sight') return <Landmark size={size} />
  if (kind === 'cafe') return <Coffee size={size} />
  return <Palette size={size} />
}

export function Workspace({ days, setDays, onBack, onLive, notify }: WorkspaceProps) {
  const [selectedDayId, setSelectedDayId] = useState(days[0].id)
  const [selectedActivityId, setSelectedActivityId] = useState(days[0].activities[0].id)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalName>(null)
  const [inspectorTab, setInspectorTab] = useState<'detail' | 'members'>('detail')
  const [zoom, setZoom] = useState(1)
  const [mapFilter, setMapFilter] = useState<'all' | 'food' | 'experience'>('all')
  const [pace, setPace] = useState(56)
  const [budgetPreference, setBudgetPreference] = useState(50)
  const [directorInput, setDirectorInput] = useState('')
  const [copied, setCopied] = useState(false)

  const currentDay = days.find((day) => day.id === selectedDayId) ?? days[0]
  const selectedActivity = currentDay.activities.find((item) => item.id === selectedActivityId) ?? currentDay.activities[0]
  const totalCost = getTotalCost(days)
  const visibleMapActivities = currentDay.activities.filter((item) => mapFilter === 'all' || (mapFilter === 'food' ? item.kind === 'food' : item.kind !== 'food'))
  const dayIndex = days.findIndex((day) => day.id === currentDay.id)

  const updateActivity = (id: string, updates: Partial<Activity>) => {
    setDays(days.map((day) => day.id !== currentDay.id ? day : {
      ...day,
      activities: day.activities.map((item) => item.id === id ? { ...item, ...updates } : item),
    }))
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
        setDays(next)
        notify('片段顺序已调整', '时间轴已重新衔接，锁定节点保持不动。')
      }
    }
    setDraggedId(null)
  }

  const removeActivity = (id: string) => {
    const item = currentDay.activities.find((activity) => activity.id === id)
    if (!item || item.locked) return
    setDays(days.map((day) => day.id === currentDay.id ? { ...day, activities: day.activities.filter((activity) => activity.id !== id) } : day))
    notify('已留出一些空白', `“${item.title}”已移除，不会自动塞入新地点。`)
  }

  const addActivity = () => {
    const newItem: Activity = {
      id: `free-walk-${Date.now()}`,
      title: '金鱼巷 · 自由散步',
      kind: 'sight',
      time: '20:30',
      duration: 45,
      cost: 0,
      location: '金鱼巷及周边街巷',
      area: '古城区',
      description: '导演补充的一段低强度自由散步，没有必须完成的打卡点，可按体力随时结束。',
      tags: ['自由安排', '少台阶', '可取消'],
      planB: '累了就直接回酒店，不影响其他已锁定安排。',
      x: 73,
      y: 29,
      locked: false,
      alternatives: [],
    }
    setDays(days.map((day) => day.id === currentDay.id ? { ...day, activities: [...day.activities, newItem] } : day))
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
    const result = applyLateReplan(days, currentDay.id)
    setDays(result.days)
    setModal(null)
    notify('已按“起晚了”重新导演', result.removedTitle ? `保留锁定项，移除了“${result.removedTitle}”，其余片段顺延。` : '锁定项保持不变，其余片段已顺延。')
  }

  const handleRain = () => {
    setDays(applyRainReplan(days, currentDay.id))
    setModal(null)
    notify('雨天预案已启用', '户外停留已缩短，并优先替换为同区域室内体验。')
  }

  const handleBudget = () => {
    const result = applyBudgetReplan(days)
    setDays(result.days)
    setModal(null)
    notify(result.saved > 0 ? `每人可少花 ¥${result.saved}` : '当前已较节省', result.saved > 0 ? '保留了所有锁定体验，只替换高价且可替代的节点。' : '没有强行替换锁定项目或独特体验。')
  }

  const applyTuning = () => {
    let next = days
    if (pace <= 35) {
      next = next.map((day) => day.id !== currentDay.id ? day : {
        ...day,
        activities: day.activities.filter((item, index) => index === 0 || item.kind !== 'cafe' || item.locked),
      })
    }
    if (budgetPreference <= 35) next = applyBudgetReplan(next).days
    setDays(next)
    setModal(null)
    notify('旅行节奏已更新', pace <= 35 ? '减少可取消节点，并留出了更多无安排时间。' : pace >= 80 ? '已切换为尽兴节奏，可在每天末尾继续添加片段。' : '保持丰富与休息之间的平衡。')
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
        <div className="workspace-trip-title"><span>泉州 · 三日慢游</span><span className="saved-status"><Check size={12} />已保存</span></div>
        <div className="workspace-actions"><button className="secondary-button compact-button" aria-label="分享协作" onClick={() => setModal('share')}><Share2 size={15} /><span>分享协作</span></button><button className="primary-button compact-button" aria-label="进入执行模式" onClick={onLive}><Play size={15} fill="currentColor" /><span>进入执行模式</span></button></div>
      </header>

      <section className="trip-command-bar">
        <div className="day-tabs" role="tablist" aria-label="旅行日期">
          {days.map((day) => <button role="tab" aria-selected={day.id === currentDay.id} className={day.id === currentDay.id ? 'active' : ''} key={day.id} onClick={() => selectDay(day)}><small>{day.label}</small><strong>{day.date}</strong><span>{day.weekday}</span></button>)}
        </div>
        <div className="trip-command-summary">
          <div className="summary-people"><AvatarStack /><button onClick={() => setInspectorTab('members')} aria-label="查看成员偏好"><Plus size={14} /></button></div>
          <div className="summary-metric"><CircleDollarSign size={16} /><span><small>预计花费</small><strong className={totalCost > 2000 ? 'over-budget' : ''}>¥{totalCost.toLocaleString()} <em>/ 人</em></strong></span></div>
          <div className="summary-metric walking-summary"><Footprints size={16} /><span><small>今日步行</small><strong>{dayIndex === 0 ? '6.2' : dayIndex === 1 ? '7.1' : '4.3'} km</strong></span></div>
          <button className="tune-button" onClick={() => setModal('tune')}><SlidersHorizontal size={16} />调整节奏<ChevronDown size={13} /></button>
        </div>
      </section>

      <main className="director-workspace">
        <aside className="itinerary-panel">
          <div className="panel-heading"><div><p>{currentDay.theme}</p><span>{currentDay.activities.length} 个片段 · 纯体验约 {Math.round(getDayDuration(currentDay) / 60 * 10) / 10} 小时</span></div><button className="icon-button" onClick={addActivity} aria-label="添加旅行片段"><Plus size={18} /></button></div>
          <div className="itinerary-list">
            {currentDay.activities.map((item, index) => (
              <div className="itinerary-item-wrap" key={item.id}>
                <div className="timeline-time"><strong>{item.time}</strong><span>{index === 0 ? '开始' : `+${item.duration}m`}</span></div>
                <div className="timeline-rail"><span className={`timeline-dot kind-${item.kind}`} /><span className="timeline-line" /></div>
                <article
                  className={`itinerary-card kind-${item.kind} ${selectedActivity?.id === item.id ? 'selected' : ''} ${item.locked ? 'locked' : ''}`}
                  onClick={() => setSelectedActivityId(item.id)}
                  draggable={!item.locked}
                  onDragStart={() => setDraggedId(item.id)}
                  onDragEnd={() => setDraggedId(null)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => dropActivity(event, item.id)}
                >
                  <div className="itinerary-card-top"><span className="activity-kind"><KindIcon kind={item.kind} size={14} />{kindLabels[item.kind]}</span>{item.locked ? <Lock size={13} className="lock-indicator" /> : <GripVertical size={16} className="drag-indicator" />}</div>
                  <h3>{item.title}</h3>
                  <p><MapPin size={12} />{item.location}</p>
                  <div className="itinerary-card-bottom"><span><Clock3 size={12} />{item.duration} 分钟</span><span>{item.cost === 0 ? '免费' : `¥${item.cost} / 人`}</span>{index === 0 && <span className="gentle-start"><Sun size={12} />不早起</span>}</div>
                </article>
              </div>
            ))}
            {currentDay.activities.length < 6 && <button className="add-stop-button" onClick={addActivity}><Plus size={16} />给这一天加一个片段<span>或留点空白也很好</span></button>}
          </div>
        </aside>

        <section className="map-panel" aria-label="泉州行程示意图">
          <div className="map-topbar"><span className="map-demo-label">路线示意图 · 非实时地图</span><div><button className={`map-filter ${mapFilter === 'all' ? 'active' : ''}`} aria-pressed={mapFilter === 'all'} onClick={() => setMapFilter('all')}>全部</button><button className={`map-filter ${mapFilter === 'food' ? 'active' : ''}`} aria-pressed={mapFilter === 'food'} onClick={() => setMapFilter('food')}>餐饮</button><button className={`map-filter ${mapFilter === 'experience' ? 'active' : ''}`} aria-pressed={mapFilter === 'experience'} onClick={() => setMapFilter('experience')}>体验</button></div></div>
          <div className="map-canvas">
            <div className="map-canvas-inner" style={{ transform: `scale(${zoom})` }}>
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
            </div>
            <div className="map-controls"><button onClick={() => setZoom(Math.min(1.4, zoom + 0.1))} aria-label="放大地图"><Plus size={18} /></button><button onClick={() => setZoom(Math.max(0.9, zoom - 0.1))} aria-label="缩小地图"><Minus size={18} /></button><button onClick={() => setZoom(1)} aria-label="重置地图缩放"><Maximize2 size={16} /></button></div>
            <div className="map-weather"><Sun size={17} /><span><strong>22°C</strong><small>晴 · 适合散步</small></span></div>
            <div className="map-legend"><span><i className="legend-food" />美食</span><span><i className="legend-sight" />风景</span><span><i className="legend-experience" />体验</span></div>
          </div>
          <div className="disruption-bar"><div className="disruption-title"><span><Sparkles size={15} /></span><div><strong>计划有变？</strong><small>锁定重要的事，其他交给导演</small></div></div><div className="disruption-actions"><button onClick={handleLate}><BedDouble size={15} />起晚了</button><button onClick={handleRain}><CloudRain size={15} />下雨了</button><button onClick={handleBudget}><WalletCards size={15} />想省钱</button><button className="director-chat-button" onClick={() => setModal('director')}><MessageCircle size={15} />告诉导演</button></div></div>
        </section>

        <aside className="inspector-panel">
          <div className="inspector-tabs"><button className={inspectorTab === 'detail' ? 'active' : ''} onClick={() => setInspectorTab('detail')}>片段详情</button><button className={inspectorTab === 'members' ? 'active' : ''} onClick={() => setInspectorTab('members')}>成员偏好<span>3</span></button></div>
          {inspectorTab === 'members' ? (
            <div className="members-panel">
              <div className="member-match"><span>92<small>%</small></span><div><strong>本日偏好契合度</strong><p>所有必去项都已保留</p></div></div>
              {members.map((member) => <article className="member-card" key={member.id}><header><span className="avatar" style={{ background: member.color }}>{member.initials}</span><div><strong>{member.name}</strong><small>{member.role}</small></div><Check size={15} /></header><p>{member.preference}</p><dl><div><dt>必去</dt><dd>{member.must}</dd></div><div><dt>避免</dt><dd>{member.avoid}</dd></div><div><dt>预算</dt><dd>¥{member.budget} 内</dd></div></dl></article>)}
              <button className="secondary-button full-width" onClick={() => notify('分歧检查完成', '当前方案已满足 3 位成员的核心需求，没有新的时间冲突。')}><Vote size={16} />重新检查分歧</button>
            </div>
          ) : selectedActivity ? (
            <div className="activity-inspector">
              <div className={`inspector-visual kind-${selectedActivity.kind}`}><KindIcon kind={selectedActivity.kind} size={32} /><span>{kindLabels[selectedActivity.kind]}</span><small>QUANZHOU · DAY {dayIndex + 1}</small><div className="inspector-visual-lines" /></div>
              <div className="inspector-content"><span className="inspector-eyebrow">SCENE {String(currentDay.activities.findIndex((item) => item.id === selectedActivity.id) + 1).padStart(2, '0')}</span><h2>{selectedActivity.title}</h2><p className="inspector-description">{selectedActivity.description}</p><div className="activity-tags">{selectedActivity.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
                <div className="inspector-fields"><label><span><Clock3 size={14} />开始时间</span><input type="time" value={selectedActivity.time} onChange={(event) => updateActivity(selectedActivity.id, { time: event.target.value })} /></label><label><span><Route size={14} />停留时长</span><select value={selectedActivity.duration} onChange={(event) => updateActivity(selectedActivity.id, { duration: Number(event.target.value) })}><option value="45">45 分钟</option><option value="60">1 小时</option><option value="70">1 小时 10 分</option><option value="75">1 小时 15 分</option><option value="90">1.5 小时</option><option value="100">1 小时 40 分</option><option value="120">2 小时</option></select></label><label><span><CircleDollarSign size={14} />人均费用</span><div className="cost-input"><span>¥</span><input type="number" min="0" value={selectedActivity.cost} onChange={(event) => updateActivity(selectedActivity.id, { cost: Math.max(0, Number(event.target.value)) })} /></div></label><label><span><MapPin size={14} />所在区域</span><div className="static-field">{selectedActivity.area}</div></label></div>
                {selectedActivity.reservation && <div className="reservation-note"><CalendarDays size={15} /><span>{selectedActivity.reservation}</span></div>}
                <button className={`lock-button ${selectedActivity.locked ? 'is-locked' : ''}`} onClick={() => updateActivity(selectedActivity.id, { locked: !selectedActivity.locked })}>{selectedActivity.locked ? <Lock size={16} /> : <Unlock size={16} />}<span><strong>{selectedActivity.locked ? '已锁定这个片段' : '锁定这个片段'}</strong><small>{selectedActivity.locked ? '智能重排时会保留它' : '锁定后，重排不会改变它'}</small></span><span className="switch"><i /></span></button>
                <div className="plan-b-box"><div><ShieldCheck size={16} /><strong>PLAN B</strong></div><p>{selectedActivity.planB}</p></div>
                <div className="inspector-actions"><button className="secondary-button" disabled={selectedActivity.alternatives.length === 0} onClick={() => replaceActivity(selectedActivity.id)}><RefreshCw size={15} />{selectedActivity.alternatives.length ? '换一个选择' : '暂无同类替换'}</button><button className="danger-button" disabled={selectedActivity.locked} onClick={() => removeActivity(selectedActivity.id)} aria-label="删除这个片段"><Trash2 size={16} /></button></div>
              </div>
            </div>
          ) : <div className="empty-inspector">选择一个片段查看详情</div>}
        </aside>
      </main>
      <footer className="workspace-statusbar"><span><span className="status-dot" />所有改动已保存在此浏览器</span><span>提示：拖动未锁定卡片可调整顺序，点击地图标记可定位片段。</span><button onClick={onLive}>切换到手机执行视图<ArrowRight size={13} /></button></footer>

      {modal === 'share' && <Modal title="邀请朋友，一起导演" onClose={() => setModal(null)} className="share-modal"><div className="share-trip-summary"><span className="share-icon"><Users size={24} /></span><div><strong>泉州 · 三日慢游</strong><p>3 位成员 · 3 天 2 晚 · 所有核心偏好已满足</p></div></div><div className="share-members">{members.map((member) => <div key={member.id}><span className="avatar" style={{ background: member.color }}>{member.initials}</span><span>{member.name}</span><small>{member.role}</small><Check size={14} /></div>)}</div><label className="share-link-label"><Link2 size={15} />协作链接<span>可查看与投票</span></label><div className="share-link-box"><input readOnly value={`${window.location.origin}${window.location.pathname}#shared-trip-demo`} /><button onClick={copyShareLink}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button></div><p className="prototype-disclaimer">原型提示：当前协作链接仅用于展示。正式产品需要通过后端鉴权控制查看、编辑与投票权限。</p><button className="primary-button full-width" onClick={() => { setModal(null); setInspectorTab('members') }}>查看大家的偏好<ArrowRight size={16} /></button></Modal>}

      {modal === 'tune' && <Modal title="这趟旅行，想怎么导？" onClose={() => setModal(null)} className="tune-modal"><p className="modal-intro">不需要重写需求。拖动滑杆，导演会保留必去项，并调整其他片段。</p><div className="tuning-control"><div><span>行程节奏</span><strong>{pace <= 35 ? '松弛' : pace >= 80 ? '尽兴' : '均衡'}</strong></div><input type="range" min="0" max="100" value={pace} onChange={(event) => setPace(Number(event.target.value))} style={{ '--range-progress': `${pace}%` } as CSSProperties} /><div className="range-labels"><span>留白更多</span><span>体验更多</span></div></div><div className="tuning-control"><div><span>预算倾向</span><strong>{budgetPreference <= 35 ? '尽量节省' : budgetPreference >= 80 ? '舒适优先' : '合理分配'}</strong></div><input type="range" min="0" max="100" value={budgetPreference} onChange={(event) => setBudgetPreference(Number(event.target.value))} style={{ '--range-progress': `${budgetPreference}%` } as CSSProperties} /><div className="range-labels"><span>能省则省</span><span>体验优先</span></div></div><div className="tuning-summary"><Sparkles size={17} /><p>{pace <= 35 ? '将移除今天可取消的咖啡休息节点，不自动补入新地点。' : '保留现有核心体验与合理休息，不改变已锁定节点。'}{budgetPreference <= 35 ? ' 同时寻找可替代的付费节点，降低费用。' : ''}</p></div><button className="primary-button full-width" onClick={applyTuning}>应用调整<ArrowRight size={16} /></button></Modal>}

      {modal === 'director' && <Modal title="告诉导演，现在怎么了？" onClose={() => setModal(null)} className="director-modal"><p className="modal-intro">说人话就好。导演会保留预约、返程和其他锁定事项。</p><div className="director-suggestions"><button onClick={handleLate}><BedDouble size={17} />我们起晚了，今天别太赶</button><button onClick={handleRain}><CloudRain size={17} />外面下雨了，多安排室内</button><button onClick={handleBudget}><WalletCards size={17} />预算超了，但别牺牲核心体验</button></div><div className="director-input"><textarea autoFocus rows={3} placeholder="例如：我们有点累，下午想少去一个地方，但晚餐不变…" value={directorInput} onChange={(event) => setDirectorInput(event.target.value)} /><button onClick={submitDirectorRequest} disabled={!directorInput.trim()} aria-label="发送给导演"><Send size={18} /></button></div><div className="director-protects"><Lock size={14} />本次重排会保护 {days.reduce((total, day) => total + day.activities.filter((item) => item.locked).length, 0)} 个已锁定片段</div></Modal>}
    </div>
  )
}
