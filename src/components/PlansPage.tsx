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
import { plans } from '../data'
import { AvatarStack, Brand, Landscape } from './Ui'

interface PlansPageProps {
  selectedPlan: string
  onSelect: (id: string) => void
  onEnter: () => void
  onBack: () => void
}

export function PlansPage({ selectedPlan, onSelect, onEnter, onBack }: PlansPageProps) {
  const selected = plans.find((plan) => plan.id === selectedPlan) ?? plans[1]

  return (
    <div className="plans-page">
      <header className="site-header shell">
        <Brand onClick={onBack} />
        <div className="plan-header-center"><span>旅行剧本</span><strong>泉州 · 3 天 2 晚</strong></div>
        <button className="secondary-button compact-button" onClick={onBack}><PencilLine size={15} />修改需求</button>
      </header>
      <main className="shell plans-main">
        <button className="back-link" onClick={onBack}><ArrowLeft size={16} />返回需求输入</button>
        <section className="plans-heading">
          <div><p className="eyebrow">THREE WAYS TO EXPERIENCE QUANZHOU</p><h1>泉州，三种打开方式。</h1><p>没有标准答案，只有更适合你们的选择。每个版本都保留了核心体验，也做出了不同取舍。</p></div>
          <div className="director-note"><span><Sparkles size={17} /></span><p><strong>导演备注</strong>根据“不早起”和阿周的步行限制，我暂时排除了需要 7 点出发的周边路线。</p></div>
        </section>
        <div className="brief-chips"><span><MapPin size={14} />上海出发</span><span><Clock3 size={14} />1月1日—3日</span><span><Users size={14} />3 人</span><span>总预算 ¥6,000</span><span className="soft-chip">古城 / 小吃 / 设计小店</span></div>

        <section className="plan-cards" aria-label="三种旅行方案">
          {plans.map((plan, index) => (
            <article className={`plan-card ${selectedPlan === plan.id ? 'selected' : ''}`} key={plan.id} style={{ '--plan-color': plan.color, '--plan-soft': plan.softColor } as React.CSSProperties}>
              <div className="plan-image">
                <Landscape variant={index} />
                <div className="plan-image-overlay"><span>{plan.english}</span><span>0{index + 1}</span></div>
                {plan.recommended && <span className="recommended-badge"><Sparkles size={13} />导演推荐</span>}
                <button className={`plan-radio ${selectedPlan === plan.id ? 'checked' : ''}`} onClick={() => onSelect(plan.id)} aria-label={`选择${plan.name}`}>{selectedPlan === plan.id && <Check size={16} />}</button>
              </div>
              <div className="plan-card-body">
                <div className="plan-name"><div><h2>{plan.name}</h2><p>{plan.tagline}</p></div><span className="plan-price"><small>预计</small><strong>¥{plan.price.toLocaleString()}</strong><small>/ 人</small></span></div>
                <p className="plan-description">{plan.description}</p>
                <div className="plan-highlights">{plan.highlights.map((item) => <span key={item}>{item}</span>)}</div>
                <div className="plan-metrics">
                  <div><Footprints size={17} /><span><small>日均步行</small><strong>{plan.walking}</strong></span></div>
                  <div><Clock3 size={17} /><span><small>起床时间</small><strong>{plan.wake}</strong></span></div>
                  <div><Gauge size={17} /><span><small>行程强度</small><strong>{plan.intensity < 40 ? '松弛' : plan.intensity < 70 ? '适中' : '充实'}</strong></span></div>
                </div>
                <div className="intensity-track"><span style={{ width: `${plan.intensity}%` }} /></div>
                <div className="tradeoff"><Info size={15} /><p><strong>需要取舍：</strong>{plan.tradeoff}</p></div>
                <button className={`plan-select-button ${selectedPlan === plan.id ? 'active' : ''}`} onClick={() => onSelect(plan.id)}>{selectedPlan === plan.id ? <><Check size={16} />已选择这个版本</> : '选择这个版本'}</button>
              </div>
            </article>
          ))}
        </section>

        <section className="compatibility-panel">
          <div className="compatibility-avatars"><AvatarStack /><span className="match-ring">92<small>%</small></span></div>
          <div><p className="eyebrow">TRAVEL TOGETHER, HAPPILY</p><h3>不是一个人满意，是三个人都舒服。</h3><p>均衡版满足 3 个人的必去项，并把阿周每日连续步行控制在 45 分钟内。</p></div>
          <div className="compatibility-tags"><span><Check size={13} />小林的古城</span><span><Check size={13} />陈陈的小店</span><span><Check size={13} />阿周的日落</span></div>
          <Leaf className="compatibility-leaf" size={72} strokeWidth={1} />
        </section>
      </main>
      <div className="plan-bottom-bar">
        <div className="shell"><div><small>你已选择</small><strong>{selected.name} · 泉州 3 天 2 晚</strong></div><span className="bottom-price">¥{selected.price.toLocaleString()} <small>/ 人</small></span><button className="primary-button" onClick={onEnter}>进入导演工作台<ArrowRight size={17} /></button></div>
      </div>
    </div>
  )
}
