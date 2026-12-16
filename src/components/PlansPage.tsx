import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  Footprints,
  Gauge,
  Info,
  Leaf,
  MapPin,
  PencilLine,
  Sparkles,
  Users,
} from 'lucide-react'
import { plans as demoPlans } from '../data'
import type { PlanOption } from '../types'
import { AvatarStack, Brand, Landscape } from './Ui'

interface PlansPageProps {
  selectedPlan: string
  onSelect: (id: string) => void
  onEnter: () => void
  onBack: () => void
  planOptions?: PlanOption[]
  isReal?: boolean
  destination?: string
}

export function PlansPage({ selectedPlan, onSelect, onEnter, onBack, planOptions, isReal = false, destination = '泉州' }: PlansPageProps) {
  const availablePlans = planOptions ?? demoPlans
  const selected = availablePlans.find((plan) => plan.id === selectedPlan) ?? availablePlans[0]

  if (!selected) {
    return <main className="plans-empty"><Brand onClick={onBack} /><h1>还没有可选择的方案</h1><p>真实服务尚未返回有效方案，请返回检查目的地或服务配置。</p><button className="primary-button" onClick={onBack}>返回需求输入</button></main>
  }

  return (
    <div className="plans-page">
      <header className="site-header shell">
        <Brand onClick={onBack} />
        <div className="plan-header-center"><span>{isReal ? '真实生成方案' : '旅行剧本'}</span><strong>{destination} · 旅行方案</strong></div>
        <button className="secondary-button compact-button" onClick={onBack}><PencilLine size={15} />修改需求</button>
      </header>
      <main className="shell plans-main">
        <button className="back-link" onClick={onBack}><ArrowLeft size={16} />返回需求输入</button>
        <section className="plans-heading">
          <div><p className="eyebrow">{isReal ? 'PLANS BUILT FROM REAL POI CANDIDATES' : 'THREE WAYS TO EXPERIENCE QUANZHOU'}</p><h1>{isReal ? `${destination}，为你生成的旅行方案。` : '泉州，三种打开方式。'}</h1><p>{isReal ? '每个方案都只使用地图服务返回的候选地点。价格、营业时间与路线仍需进一步核验，不用演示数据填充缺失信息。' : '没有标准答案，只有更适合你们的选择。每个版本都保留了核心体验，也做出了不同取舍。'}</p></div>
          <div className="director-note"><span><Sparkles size={17} /></span><p><strong>{isReal ? '数据边界' : '导演备注'}</strong>{isReal ? 'AI 只能从真实候选 POI 中选择，费用未知时会明确标注；正式出发前请核实营业和预约信息。' : '根据“不早起”和阿周的步行限制，我暂时排除了需要 7 点出发的周边路线。'}</p></div>
        </section>
        <div className="brief-chips">{isReal ? <><span><MapPin size={14} />{destination}</span><span><Check size={14} />真实候选 POI</span><span className="soft-chip">AI 生成内容 · 请核验</span></> : <><span><MapPin size={14} />上海出发</span><span><Clock3 size={14} />1月1日—3日</span><span><Users size={14} />3 人</span><span>总预算 ¥6,000</span><span className="soft-chip">古城 / 小吃 / 设计小店</span></>}</div>

        <section className="plan-cards" aria-label="三种旅行方案">
          {availablePlans.map((plan, index) => (
            <article className={`plan-card ${selected.id === plan.id ? 'selected' : ''}`} key={plan.id} style={{ '--plan-color': plan.color ?? '#173f35', '--plan-soft': plan.softColor ?? '#e3ebe5' } as React.CSSProperties}>
              <div className="plan-image">
                <Landscape variant={index} />
                <div className="plan-image-overlay"><span>{plan.english ?? 'REAL POI ITINERARY'}</span><span>0{index + 1}</span></div>
                {plan.recommended && <span className="recommended-badge"><Sparkles size={13} />导演推荐</span>}
                <button className={`plan-radio ${selected.id === plan.id ? 'checked' : ''}`} onClick={() => onSelect(plan.id)} aria-label={`选择${plan.name}`}>{selected.id === plan.id && <Check size={16} />}</button>
              </div>
              <div className="plan-card-body">
                <div className="plan-name"><div><h2>{plan.name}</h2><p>{plan.tagline ?? '真实地点生成方案'}</p></div>{plan.price === undefined ? <span className="plan-price"><strong>待计算</strong></span> : <span className="plan-price"><small>预计</small><strong>¥{plan.price.toLocaleString()}</strong><small>/ 人</small></span>}</div>
                <p className="plan-description">{plan.description}</p>
                <div className="plan-highlights">{(plan.highlights ?? ['真实地点候选']).map((item) => <span key={item}>{item}</span>)}</div>
                <div className="plan-metrics">
                  <div><Footprints size={17} /><span><small>日均步行</small><strong>{plan.walking ?? '待计算'}</strong></span></div>
                  <div><Clock3 size={17} /><span><small>起床时间</small><strong>{plan.wake ?? '待评估'}</strong></span></div>
                  <div><Gauge size={17} /><span><small>行程强度</small><strong>{plan.intensity === undefined ? '待评估' : plan.intensity < 40 ? '松弛' : plan.intensity < 70 ? '适中' : '充实'}</strong></span></div>
                </div>
                <div className="intensity-track"><span style={{ width: `${plan.intensity ?? 0}%` }} /></div>
                <div className="tradeoff"><Info size={15} /><p><strong>{isReal ? '待确认：' : '需要取舍：'}</strong>{plan.tradeoff ?? '路线、费用与体力消耗仍需在编辑器中确认。'}</p></div>
                <button className={`plan-select-button ${selected.id === plan.id ? 'active' : ''}`} onClick={() => onSelect(plan.id)}>{selected.id === plan.id ? <><Check size={16} />已选择这个版本</> : '选择这个版本'}</button>
              </div>
            </article>
          ))}
        </section>

        {!isReal && <section className="compatibility-panel">
          <div className="compatibility-avatars"><AvatarStack /><span className="match-ring">92<small>%</small></span></div>
          <div><p className="eyebrow">TRAVEL TOGETHER, HAPPILY</p><h3>不是一个人满意，是三个人都舒服。</h3><p>均衡版满足 3 个人的必去项，并把阿周每日连续步行控制在 45 分钟内。</p></div>
          <div className="compatibility-tags"><span><Check size={13} />小林的古城</span><span><Check size={13} />陈陈的小店</span><span><Check size={13} />阿周的日落</span></div>
          <Leaf className="compatibility-leaf" size={72} strokeWidth={1} />
        </section>}
      </main>
      <div className="plan-bottom-bar">
        <div className="shell"><div><small>你已选择</small><strong>{selected.name} · {destination}</strong></div><span className="bottom-price">{selected.price === undefined ? '费用待计算' : <>¥{selected.price.toLocaleString()} <small>/ 人</small></>}</span><button className="primary-button" onClick={onEnter}>进入导演工作台<ArrowRight size={17} /></button></div>
      </div>
    </div>
  )
}
