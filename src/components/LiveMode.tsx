import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CloudRain,
  Coffee,
  Footprints,
  Landmark,
  ListChecks,
  MapPin,
  MessageCircle,
  Navigation,
  Palette,
  Play,
  ShieldCheck,
  Sparkles,
  Sun,
  Utensils,
  WalletCards,
} from 'lucide-react'
import { BASE_COST_PER_PERSON, getTotalCost } from '../lib/planner'
import { applyLateReplan, applyRainReplan } from '../lib/planner'
import { apiClient } from '../api/client'
import type { ActivityKind, DayPlan } from '../types'
import { AvatarStack, Brand, Modal } from './Ui'

interface LiveModeProps {
  days: DayPlan[]
  setDays: (days: DayPlan[]) => void
  onBack: () => void
  notify: (title: string, detail?: string) => void
  isReal?: boolean
  travelerCount?: number
  budgetTotal?: number
  canEdit?: boolean
  destination?: string
  memberCount?: number
  tripId?: string
  tripStatus?: string
}

type LiveTab = 'today' | 'schedule' | 'budget'

function LiveKindIcon({ kind }: { kind: ActivityKind }) {
  if (kind === 'food') return <Utensils size={18} />
  if (kind === 'sight') return <Landmark size={18} />
  if (kind === 'cafe') return <Coffee size={18} />
  return <Palette size={18} />
}

export function LiveMode({ days, setDays, onBack, notify, isReal = false, travelerCount, budgetTotal, canEdit = true, destination = '泉州', memberCount, tripId, tripStatus }: LiveModeProps) {
  const [dayId, setDayId] = useState(days[0].id)
  const [completed, setCompleted] = useState<string[]>(isReal ? [] : ['brunch'])
  const [progressSaving, setProgressSaving] = useState(false)
  const [tab, setTab] = useState<LiveTab>('today')
  const [showDirector, setShowDirector] = useState(false)
  const currentDay = days.find((day) => day.id === dayId) ?? days[0]
  const nextIndex = currentDay.activities.findIndex((item) => !completed.includes(item.id))
  const next = currentDay.activities[nextIndex === -1 ? currentDay.activities.length - 1 : nextIndex]
  const knownActivityCost = days.reduce((sum, day) => sum + day.activities.reduce((daySum, item) => daySum + (item.costStatus === 'unknown' ? 0 : item.cost), 0), 0)
  const hasUnknownCost = days.some((day) => day.activities.some((item) => item.costStatus === 'unknown'))
  const unverifiedCount = days.reduce((sum, day) => sum + day.activities.filter((item) => item.verificationStatus !== 'verified').length, 0)
  const total = isReal ? knownActivityCost : getTotalCost(days)
  const activityCost = isReal ? knownActivityCost : total - BASE_COST_PER_PERSON
  const people = travelerCount ?? (isReal ? 0 : 3)
  const perPersonBudget = budgetTotal && travelerCount ? budgetTotal / travelerCount : isReal ? 0 : 2000
  const editAllowed = !isReal || canEdit

  useEffect(() => {
    let active = true
    if (!isReal || !tripId) {
      setCompleted(isReal ? [] : ['brunch'])
      return () => { active = false }
    }
    apiClient.getProgress(tripId)
      .then((result) => {
        if (active) setCompleted(result.progress.filter((item) => item.completedAt).map((item) => item.activityId))
      })
      .catch(() => {
        if (active) notify('执行进度加载失败', '你仍可查看行程；完成状态将在下一次成功保存后同步。')
      })
    return () => { active = false }
  }, [isReal, tripId])

  const completeNext = async () => {
    if (!next || progressSaving) return
    if (isReal && tripId) {
      setProgressSaving(true)
      try {
        await apiClient.setProgress(tripId, next.id, true)
      } catch {
        notify('进度未保存', '请检查网络后重试，界面不会提前推进下一站。')
        return
      } finally {
        setProgressSaving(false)
      }
    }
    setCompleted((items) => items.includes(next.id) ? items : [...items, next.id])
    notify('已完成这个片段', nextIndex + 1 < currentDay.activities.length ? '下一站已更新，愿你玩得开心。' : '今天的剧本已完成，剩下的时间自由发挥。')
  }

  const openNavigation = () => {
    if (!next) return
    window.open(`https://uri.amap.com/search?keyword=${encodeURIComponent(next.location)}`, '_blank', 'noopener,noreferrer')
  }

  const handleLate = () => {
    if (!editAllowed) return
    const result = applyLateReplan(days, currentDay.id)
    setDays(result.days)
    setShowDirector(false)
    notify(isReal ? '已按本地规则调整时间草稿' : '后续片段已重排', isReal ? '未调用实时地图，请检查交通与营业时间。' : result.removedTitle ? `已移除“${result.removedTitle}”，锁定事项不变。` : '已保留锁定事项并顺延其他片段。')
  }

  const handleRain = () => {
    if (!editAllowed) return
    if (isReal) {
      setShowDirector(false)
      notify('尚未启用实时雨天重排', '天气与室内信息不足，真实行程未被自动修改。')
      return
    }
    setDays(applyRainReplan(days, currentDay.id))
    setShowDirector(false)
    notify('已切换雨天剧本', '下一站和后续路线已同步更新。')
  }

  return (
    <div className="live-page">
      <aside className="live-desktop-aside">
        <Brand onClick={onBack} />
        <button className="back-link" onClick={onBack}><ArrowLeft size={16} />返回导演工作台</button>
        <div className="live-aside-copy"><p className="eyebrow">SWITCH TO TRAVEL MODE</p><h1>规划时很丰富，<br />旅行时很简单。</h1><p>不用再看复杂的表格。只保留此刻需要的导航、预约与下一步，让注意力回到旅行本身。</p></div>
        <div className="live-aside-features"><span><Check size={15} />下一站清晰提醒</span><span><Check size={15} />锁定预约与返程缓冲</span><span><Check size={15} />一键启动 Plan B</span><span><Check size={15} />同行成员实时同步</span></div>
        <div className="live-aside-note"><Sparkles size={17} /><p>点击手机里的“已到达”，看看执行视图如何自动推进。</p></div>
        <small className="live-demo-caption">{isReal ? '真实行程执行视图 · 天气与路线信息仍需核验' : '交互原型 · 时间与天气均为演示数据'}</small>
      </aside>

      <main className="phone-stage">
        <div className="phone-decoration phone-decoration-one" /><div className="phone-decoration phone-decoration-two" />
        <section className="live-phone" aria-label="手机执行模式原型">
          <header className="live-header">
            <div><small>{isReal ? destination : '泉州'} · 第 {days.findIndex((day) => day.id === currentDay.id) + 1} 天</small><h2>{currentDay.theme.split(' · ')[0]}</h2></div>
            <button className="live-avatar-button" onClick={onBack} aria-label="返回工作台">{isReal ? <span className="live-real-context">{memberCount ?? people ?? 0} 人</span> : <AvatarStack dark />}</button>
          </header>
          <div className="live-weather"><span><Sun size={14} />{isReal ? '天气待核实' : '22°C · 晴'}</span><span>{isReal ? `${currentDay.date} · ${currentDay.weekday}` : `1月${days.findIndex((day) => day.id === currentDay.id) + 1}日 · ${currentDay.weekday}`}</span><span>{isReal ? '执行视图' : '演示 11:20'}</span></div>

          <div className="live-day-switcher" aria-label="切换执行日期">{days.map((day) => <button key={day.id} className={day.id === currentDay.id ? 'active' : ''} onClick={() => setDayId(day.id)}>{day.label}<small>{day.date}</small></button>)}</div>

          <div className="live-content">
            {isReal && (tripStatus !== 'confirmed' || unverifiedCount > 0) && <div className="live-unconfirmed-banner">草稿预览 · {unverifiedCount > 0 ? `${unverifiedCount} 个节点待核验` : '行程尚未确认'}，请勿直接作为出发依据。</div>}
            {tab === 'today' && next && <>
              <section className="next-scene-card">
                <div className="next-scene-map">
                  <svg viewBox="0 0 430 150" preserveAspectRatio="none" aria-hidden="true"><rect width="430" height="150" fill="#e3e7dc" /><g fill="none" stroke="#faf8f1" strokeWidth="8"><path d="M-10 110L445 30" /><path d="M50-10L150 170" /><path d="M260-10L330 170" /></g><path d="M56 116C135 109 159 58 235 70s89-16 140-30" fill="none" stroke="#df805a" strokeWidth="3" strokeDasharray="5 5" /><circle cx="56" cy="116" r="7" fill="#fff" stroke="#173f35" strokeWidth="4" /><circle cx="375" cy="40" r="9" fill="#ef8354" stroke="#fff" strokeWidth="4" /></svg>
                  <span className="walk-time"><Footprints size={13} />{isReal ? next.travelFromPrevious?.status === 'verified' ? `步行约 ${Math.max(1, Math.ceil(next.travelFromPrevious.durationSeconds / 60))} 分钟` : next.travelFromPrevious?.status === 'not_applicable' ? '当天首个节点' : '路线时间待地图服务确认' : '步行约 12 分钟'}</span>
                </div>
                <div className="next-scene-body"><div className="next-label"><span><Play size={11} fill="currentColor" />NEXT UP</span><small>{next.time} — {next.duration} 分钟</small></div><h1>{next.title}</h1><p><MapPin size={14} />{next.location}</p><div className="next-tags">{next.tags.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}</div>{isReal && <div className={`live-verification-warning ${next.verificationStatus === 'verified' ? 'verified' : ''}`}>{next.verificationStatus === 'verified' ? '营业与预约信息已人工核验' : '该节点营业/预约信息待核实，执行前请先确认'}</div>}<div className="next-actions"><button className="primary-button" onClick={openNavigation}><Navigation size={16} />导航前往</button><button className="arrived-button" disabled={progressSaving} onClick={() => void completeNext()}><Check size={17} />{progressSaving ? '保存中…' : '已到达'}</button></div></div>
              </section>

              {next.planB && <button className="live-plan-b" disabled={!editAllowed} onClick={handleRain}><ShieldCheck size={18} /><span><strong>有变化？看看 Plan B</strong><small>{next.planB}</small></span><ChevronRight size={16} /></button>}

              <section className="live-timeline"><div className="live-section-heading"><h3>今天的接下来的片段</h3><button onClick={() => setTab('schedule')}>完整行程<ArrowRight size={13} /></button></div>{currentDay.activities.map((item) => {
                const isDone = completed.includes(item.id)
                const isNext = item.id === next.id
                return <div className={`live-timeline-item ${isDone ? 'done' : ''} ${isNext ? 'current' : ''}`} key={item.id}><time>{item.time}</time><span className={`live-kind-icon kind-${item.kind}`}>{isDone ? <Check size={15} /> : <LiveKindIcon kind={item.kind} />}</span><div><strong>{item.title}</strong><small>{isDone ? '已完成' : `${item.duration} 分钟 · ${item.costStatus === 'unknown' ? '费用待核实' : item.cost ? `¥${item.cost}/人` : '免费'}`}</small></div>{isNext && <span className="now-badge">下一站</span>}</div>
              })}</section>
            </>}

            {tab === 'schedule' && <section className="full-schedule"><div className="live-section-heading"><h3>{isReal ? '完整旅行剧本' : '三天完整剧本'}</h3><span>{days.reduce((sum, day) => sum + day.activities.length, 0)} 个片段</span></div>{days.map((day) => <article key={day.id}><header><div><small>{day.label}</small><strong>{day.date} · {day.weekday}</strong></div><span>{day.theme}</span></header>{day.activities.map((item) => <div className="schedule-row" key={item.id}><time>{item.time}</time><span className={`live-kind-icon kind-${item.kind}`}><LiveKindIcon kind={item.kind} /></span><div><strong>{item.title}</strong><small>{item.location}</small></div>{item.locked && <span className="schedule-lock">已锁定</span>}</div>)}</article>)}</section>}

            {tab === 'budget' && <section className="live-budget"><div className="live-section-heading"><h3>这趟旅行的预算</h3><span>{people > 0 ? `${people} 人同行` : '人数未设置'}</span></div><div className="budget-hero"><small>{isReal ? '当前已知费用 / 人' : '当前预计 / 人'}</small><strong>¥{total.toLocaleString()}</strong><span>{isReal && hasUnknownCost ? '仍有费用待核实 · ' : ''}{perPersonBudget > 0 ? <>预算 ¥{perPersonBudget.toLocaleString()} · {total <= perPersonBudget ? `还可自由支配 ¥${Math.round(perPersonBudget - total)}` : '已超出预算'}</> : '预算未设置'}</span><div className="budget-progress"><i style={{ width: `${perPersonBudget > 0 ? Math.min(100, total / perPersonBudget * 100) : 0}%` }} /></div></div><div className="budget-breakdown"><div><span className="budget-icon"><CalendarDays size={18} /></span><p><strong>{isReal ? '未计入的费用' : '大交通与住宿'}</strong><small>{isReal ? '交通、住宿与未知费用需另行确认' : '演示估算，未接真实订单'}</small></p><strong>{isReal ? '待核实' : `¥${BASE_COST_PER_PERSON.toLocaleString()}`}</strong></div><div><span className="budget-icon"><WalletCards size={18} /></span><p><strong>{isReal ? '已知餐饮与体验' : '餐饮与当地体验'}</strong><small>随工作台修改实时变化</small></p><strong>¥{activityCost}</strong></div></div><div className="budget-days"><h4>按天查看体验花费</h4>{days.map((day) => <div key={day.id}><span>{day.label}</span><div><i style={{ width: `${Math.min(100, day.activities.reduce((sum, item) => sum + item.cost, 0) / 2)}%` }} /></div><strong>¥{day.activities.reduce((sum, item) => sum + item.cost, 0)}</strong></div>)}</div><p className="prototype-disclaimer">{isReal ? '仅汇总已填写的费用；未知费用、交通与住宿未计入，不构成实时报价。' : '所有价格均为原型演示估算，不构成真实报价或预订依据。'}</p></section>}
          </div>

          {editAllowed && <button className="live-director-fab" onClick={() => setShowDirector(true)}><MessageCircle size={18} /><span>临时改戏</span><Sparkles size={13} /></button>}
          <nav className="live-bottom-nav" aria-label="执行模式导航"><button className={tab === 'today' ? 'active' : ''} onClick={() => setTab('today')}><Play size={19} /><span>此刻</span></button><button className={tab === 'schedule' ? 'active' : ''} onClick={() => setTab('schedule')}><ListChecks size={19} /><span>行程</span></button><button className={tab === 'budget' ? 'active' : ''} onClick={() => setTab('budget')}><CircleDollarSign size={19} /><span>预算</span></button></nav>
        </section>
      </main>

      {showDirector && <Modal title="临时改戏" onClose={() => setShowDirector(false)} className="live-director-modal"><p className="modal-intro">不用重新做攻略。告诉导演发生了什么，重要的预约和返程会被保留。</p><div className="director-suggestions"><button onClick={handleLate}><Clock3 size={18} /><span><strong>我们起晚了 / 想多休息</strong><small>移除可取消片段，重排后续时间</small></span><ChevronRight size={16} /></button><button onClick={handleRain}><CloudRain size={18} /><span><strong>现在下雨了</strong><small>{isReal ? '天气与室内信息待核实，不自动修改真实行程' : '切换室内节点与雨天轻量路线'}</small></span><ChevronRight size={16} /></button></div><div className="director-protects"><ShieldCheck size={15} />优先保护已锁定事项和返程安全缓冲</div><button className="secondary-button full-width" onClick={() => setShowDirector(false)}>继续当前旅程</button></Modal>}
    </div>
  )
}
