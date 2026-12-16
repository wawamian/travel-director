import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  Compass,
  MapPin,
  MousePointer2,
  Play,
  Route,
  Sparkles,
  Users,
} from 'lucide-react'
import { AvatarStack, Brand, Landscape, RegulatoryFooter } from './Ui'
import type { TripBrief } from '../api/client'

interface HomePageProps {
  onGenerate: (brief: TripBrief) => void
  onOpenDemo: () => void
  onOpenLegal: (page: 'privacy' | 'terms') => void
  onOpenAccount: () => void
  demoEnabled?: boolean
}

export function HomePage({ onGenerate, onOpenDemo, onOpenLegal, onOpenAccount, demoEnabled = true }: HomePageProps) {
  const [prompt, setPrompt] = useState('3 个朋友，元旦想去泉州玩 3 天。不想早起，偏爱古城、小吃和有点设计感的小店，总预算 6000 元。')
  const [travelers, setTravelers] = useState(3)
  const [budget, setBudget] = useState(6000)
  const [originIndex, setOriginIndex] = useState(0)
  const [dateIndex, setDateIndex] = useState(0)
  const origins = ['上海', '杭州', '北京', '广州']
  const dates = [
    { label: '1月1日 — 3日', startDate: '2027-01-01', endDate: '2027-01-03' },
    { label: '1月8日 — 10日', startDate: '2027-01-08', endDate: '2027-01-10' },
    { label: '2月1日 — 3日', startDate: '2027-02-01', endDate: '2027-02-03' },
  ]

  return (
    <div className="home-page">
      <header className="site-header shell">
        <Brand />
        <nav className="main-nav" aria-label="主导航">
          <button onClick={onOpenAccount}>我的旅程</button>
          <a href="#how-it-works">如何工作</a>
          <a href="#inspiration">旅行灵感</a>
        </nav>
        <div className="header-actions">
          <button className="text-button" onClick={demoEnabled ? onOpenDemo : onOpenAccount}>{demoEnabled ? '查看演示' : '账号登录'}</button>
          <button className="avatar avatar-you" aria-label="账号登录或我的旅程" onClick={onOpenAccount}>林</button>
        </div>
      </header>

      <main>
        <section className="hero shell">
          <div className="hero-copy">
            <div className="hero-kicker"><span><Sparkles size={14} /></span> 你的 AI 旅行导演</div>
            <h1>把模糊的向往，<br />导成<span className="hand-circle">刚刚好</span>的旅行。</h1>
            <p className="hero-description">不必刷一百篇攻略。告诉我们预算、节奏和喜欢的人，<br className="desktop-only" />一起做出一套真的能出发、随时能调整的旅行剧本。</p>

            <div className="prompt-composer">
              <label htmlFor="trip-prompt">这一次，想去哪里？</label>
              <textarea id="trip-prompt" value={prompt} maxLength={4000} onChange={(event) => setPrompt(event.target.value)} rows={3} />
              <div className="trip-controls">
                <button className="trip-control" onClick={() => setOriginIndex((originIndex + 1) % origins.length)} title="点击切换出发地"><MapPin size={16} /><span><small>出发地</small>{origins[originIndex]}</span><ChevronDown size={14} /></button>
                <button className="trip-control" onClick={() => setDateIndex((dateIndex + 1) % dates.length)} title="点击切换演示日期"><CalendarDays size={16} /><span><small>出行日期</small>{dates[dateIndex].label}</span><ChevronDown size={14} /></button>
                <button className="trip-control" onClick={() => setTravelers(travelers === 6 ? 1 : travelers + 1)} aria-label="增加同行人数"><Users size={16} /><span><small>同行人</small>{travelers} 人</span><ChevronDown size={14} /></button>
                <button className="trip-control" onClick={() => setBudget(budget >= 12000 ? 3000 : budget + 1500)} aria-label="调整总预算"><CircleDollarSign size={16} /><span><small>总预算</small>¥ {budget.toLocaleString()}</span><ChevronDown size={14} /></button>
              </div>
              <div className="composer-footer">
                <span><Sparkles size={14} />会同时给你 3 种不同节奏的方案</span>
                <button className="primary-button generate-button" onClick={() => onGenerate({ prompt, origin: origins[originIndex], destination: '泉州', startDate: dates[dateIndex].startDate, endDate: dates[dateIndex].endDate, travelers, budget })} disabled={!prompt.trim()}>
                  生成旅行剧本 <ArrowRight size={18} />
                </button>
              </div>
            </div>
            <div className="quick-prompts" id="inspiration">
              <span>试试：</span>
              <button onClick={() => setPrompt('两个人，周末从杭州出发，不想早起，找一个能看海、吃海鲜、节奏松弛的地方，总预算 3000 元。')}>周末去看海</button>
              <button onClick={() => setPrompt('带父母去一座有文化底蕴的城市，三天两晚，少步行、不爬坡，吃饭不要太辣，总预算 8000 元。')}>带父母慢游</button>
              <button onClick={() => setPrompt('一个人出发，想逛博物馆、独立书店和咖啡馆，不安排夜间活动，预算 4000 元。')}>一个人的 City Walk</button>
            </div>
          </div>

          <div className="hero-visual" aria-label="泉州三日游旅行剧本预览">
            <div className="visual-doodle visual-doodle-top">不赶路，<br />感受路。<svg viewBox="0 0 80 35"><path d="M2 30C26 5 54 7 77 14" /></svg></div>
            <div className="trip-preview-card">
              <div className="preview-image">
                <Landscape />
                <div className="preview-location"><MapPin size={13} /> 福建 · 泉州</div>
                <span className="preview-number">NO. 001</span>
              </div>
              <div className="preview-content">
                <div className="preview-title-row"><div><small>THREE DAYS IN QUANZHOU</small><h2>刺桐城，慢慢走。</h2></div><span className="round-icon"><Compass size={22} /></span></div>
                <div className="preview-meta"><span><CalendarDays size={14} />3 天 2 晚</span><span><Users size={14} />3 人同行</span><span>¥1,810 / 人</span></div>
                <div className="preview-route">
                  <div className="route-line" />
                  <div><span className="route-dot">1</span><p><strong>古城初见</strong><small>西街 · 开元寺 · 骑楼</small></p><time>DAY 1</time></div>
                  <div><span className="route-dot">2</span><p><strong>向海而行</strong><small>蟳埔村 · 洛阳桥 · 木偶戏</small></p><time>DAY 2</time></div>
                  <div><span className="route-dot">3</span><p><strong>城市余味</strong><small>博物馆 · 姜母鸭 · 返程</small></p><time>DAY 3</time></div>
                </div>
              </div>
            </div>
            <div className="floating-note floating-note-top"><span className="note-icon"><Clock3 size={17} /></span><div><small>明日出发</small><strong>09:30 以后，不早起</strong></div><Check size={16} /></div>
            <div className="floating-note floating-note-bottom"><AvatarStack /><div><small>多人偏好已协调</small><strong>3 / 3 人都满意</strong></div><span className="happy-face">☺</span></div>
            <div className="visual-stamp"><span>MADE FOR</span><strong>YOUR<br />JOURNEY</strong><span>EST. 2026</span></div>
          </div>
        </section>

        <section className="how-section shell" id="how-it-works">
          <div className="section-heading"><div><p className="eyebrow">NOT ANOTHER TRAVEL GUIDE</p><h2>不是攻略列表，是真正能出发的方案。</h2></div><p>从“随便看看”到“我们出发吧”，<br />只需要三步。</p></div>
          <div className="feature-grid">
            <article><span className="feature-number">01</span><div className="feature-icon"><MousePointer2 size={22} /></div><h3>说出你的想法</h3><p>不用先选目的地。预算、时间、体力，甚至“不想早起”，都是重要的创作brief。</p><span className="feature-link">像和朋友聊天一样简单 <ArrowUpRight size={15} /></span></article>
            <article><span className="feature-number">02</span><div className="feature-icon"><Route size={22} /></div><h3>导演你的旅程</h3><p>地图、时间轴和预算一起联动。锁定必去项，拖动其他片段，随时看看不同选择。</p><span className="feature-link">每个改动，都知道代价 <ArrowUpRight size={15} /></span></article>
            <article><span className="feature-number">03</span><div className="feature-icon"><Play size={22} /></div><h3>把变化交给导演</h3><p>起晚了、下雨了、临时累了？保留不可变的事，其他安排一键重排，还有 Plan B。</p><span className="feature-link">计划变了，心情不变 <ArrowUpRight size={15} /></span></article>
          </div>
        </section>
      </main>
      <footer className="home-footer shell"><Brand compact /><span>把计划交给导演，把期待留给旅行。</span><button className="footer-legal-link" onClick={() => onOpenLegal('privacy')}>隐私政策</button><button className="footer-legal-link" onClick={() => onOpenLegal('terms')}>用户协议</button>{demoEnabled && <button onClick={onOpenDemo}>打开泉州演示旅程 <ArrowRight size={15} /></button>}</footer>
      <RegulatoryFooter />
    </div>
  )
}
