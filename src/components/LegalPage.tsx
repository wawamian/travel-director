import { ArrowLeft, ExternalLink, FileText, Mail, ShieldCheck } from 'lucide-react'
import { Brand } from './Ui'

interface LegalPageProps {
  page: 'privacy' | 'terms'
  onBack: () => void
}

const content = {
  privacy: {
    eyebrow: 'PRIVACY POLICY',
    title: '你的旅程，默认只属于你。',
    intro: '我们遵循最小必要原则，只处理提供账号、行程规划、多人协作和安全运行所必需的信息。',
    sections: [
      {
        title: '我们处理哪些信息',
        paragraphs: [
          '账号信息包括邮箱、显示名称、加盐后的密码哈希、邀请码使用记录和可撤销的登录会话。我们不会存储明文密码。',
          '旅行信息包括你主动提供的出发地、目的地、日期、人数、预算、偏好、行程节点和协作记录。请不要在自由文本中填写证件号码、支付信息、精确住址或其他非必要敏感信息。',
          '为保障安全，我们会在必要范围内记录 IP、浏览器、请求时间、错误与安全事件。首版不默认收集连续位置。',
        ],
      },
      {
        title: '这些信息如何被使用',
        paragraphs: [
          '信息仅用于登录与账号安全、生成和保存行程、处理多人协作、提供执行辅助、排查故障以及防止滥用。行程默认私密，只有你授权的成员和有效分享访问者可以查看。',
          '我们不会出售个人旅行数据，也不会因第三方广告目的共享完整私密行程。',
        ],
      },
      {
        title: '第三方服务与数据边界',
        paragraphs: [
          '云与数据库服务用于存储账号和行程；邮件服务接收邮箱与邮件内容；地图服务接收必要的城市、搜索关键词或路线坐标；模型服务接收经整理的需求和候选地点。',
          '密码、会话令牌和密钥不会发送给地图或模型服务。实际服务商、处理目的与信息类型以本页公布时的配置为准。',
        ],
      },
      {
        title: 'Cookie、保存与删除',
        paragraphs: [
          '必要的 HttpOnly Cookie 用于维持登录，不用于跨站广告跟踪。账号、行程、日志和备份的具体保存期限以正式运营配置为准。',
          '你可以通过产品功能查看、更正、导出和删除行程、撤销分享或注销账号。备份中的删除可能存在既定周期内的延迟，并受到访问限制。',
        ],
      },
      {
        title: '未成年人、安全与政策更新',
        paragraphs: [
          '首版面向有独立旅行规划能力的成年人。涉及未成年人的信息处理应在提供相关服务前进行专门评估。',
          '重大政策变化或安全事件将按适用要求通知。历史版本和生效日期应在正式发布时保留。',
        ],
      },
    ],
  },
  terms: {
    eyebrow: 'TERMS OF SERVICE',
    title: '把建议当作参考，把安全放在前面。',
    intro: '旅行导演提供需求整理、候选方案生成、行程编辑、多人协作和执行辅助。首版为邀请制 MVP，不包含旅行产品销售与履约。',
    sections: [
      {
        title: '账号与邀请码',
        paragraphs: [
          '邀请码具有有效期、使用次数和适用范围，不得出售或绕过限制。你应使用可接收通知的邮箱，妥善保管密码和登录会话。',
          '不得冒用他人邮箱、访问未经授权的行程或协助他人绕过权限。发现账号异常时，请及时联系运营方。',
        ],
      },
      {
        title: 'AI 生成内容与旅行风险',
        paragraphs: [
          'AI 生成内容、路线、预算和开放信息可能存在错误、延迟或遗漏。即使经过数据校验，也不能保证所有信息在任何时间都准确。AI 生成内容会在相关页面进行标识。',
          '出发前和旅途中，你仍需核实地点、开放时间、预约、天气、交通、价格、退改规则和当地规定，并评估自身健康、体力、保险与紧急联络安排。',
          '旅行建议不构成冒险活动、医疗、法律或其他专业意见。遇到危险或紧急情况，应优先联系当地紧急服务和专业机构。',
        ],
      },
      {
        title: '你的内容与协作责任',
        paragraphs: [
          '你保留自己提交内容的权利，并授权我们在提供生成、存储与协作所必需的范围内处理。你应确保有权分享相关内容，不侵犯同行者或其他人的权益。',
          '不得上传违法、侵权、骚扰、恶意代码、他人敏感信息或影响服务安全的内容。',
        ],
      },
      {
        title: '公测限制与第三方服务',
        paragraphs: [
          '邀请制公测期间，目的地、生成次数和服务容量可能有限。为防止滥用或安全风险，我们可能对异常调用限流、暂停账号或撤销分享链接，并保留必要审计记录。',
          '地图、邮件和模型等第三方服务具有独立规则。第三方故障时我们会尽力降级，但不能代替第三方承担实际服务责任。',
        ],
      },
      {
        title: '删除、终止与联系',
        paragraphs: [
          '你可以按产品功能删除行程或注销账号。法定保留、备份延迟清除与安全审计信息按正式隐私政策处理。',
          '如需投诉、注销或报告安全问题，可使用本页提供的运营联系方式。',
        ],
      },
    ],
  },
} as const

export function LegalPage({ page, onBack }: LegalPageProps) {
  const copy = content[page]
  const operatorName = import.meta.env.VITE_OPERATOR_NAME?.trim() ?? ''
  const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim() ?? ''
  const modelProvider = import.meta.env.VITE_MODEL_PROVIDER_NAME?.trim() ?? ''
  const mapProvider = import.meta.env.VITE_MAP_PROVIDER_NAME?.trim() ?? ''
  const icpNumber = import.meta.env.VITE_ICP_NUMBER?.trim() ?? ''
  const missingConfiguration = !operatorName || !supportEmail || !modelProvider || !mapProvider

  return (
    <div className="legal-page">
      <header className="site-header shell"><Brand onClick={onBack} /><button className="back-link" onClick={onBack}><ArrowLeft size={16} />返回</button></header>
      <main className="legal-main shell">
        <div className="legal-hero">
          <span className="legal-icon">{page === 'privacy' ? <ShieldCheck size={25} /> : <FileText size={25} />}</span>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.intro}</p>
        </div>
        {missingConfiguration && <aside className="legal-config-warning" role="note"><strong>预发布配置提示</strong><p>运营主体、客服邮箱或实际第三方服务尚未完整配置。本页是产品化文本，不可在缺少这些信息时作为正式公开版本发布。</p></aside>}
        <div className="legal-layout">
          <aside className="legal-meta">
            <dl>
              <div><dt>运营主体</dt><dd>{operatorName || '待配置'}</dd></div>
              <div><dt>模型服务</dt><dd>{modelProvider || '待配置'}</dd></div>
              <div><dt>地图服务</dt><dd>{mapProvider || '待配置'}</dd></div>
              <div><dt>文本更新</dt><dd>2026年12月15日</dd></div>
            </dl>
            {supportEmail && <a href={`mailto:${supportEmail}`}><Mail size={15} />{supportEmail}</a>}
          </aside>
          <article className="legal-content">
            {copy.sections.map((section, index) => <section key={section.title}><span>{String(index + 1).padStart(2, '0')}</span><h2>{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>)}
          </article>
        </div>
      </main>
      <footer className="legal-footer shell"><span>© 2026 {operatorName || '旅行导演（预发布）'}</span>{icpNumber && <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">{icpNumber}<ExternalLink size={12} /></a>}</footer>
    </div>
  )
}
