import { useEffect, useState } from 'react'
import { ApiError, apiClient } from './api/client'
import type { InviteRole, TripBrief, TripDetails, TripMember, TripVote, User, VoteValue } from './api/client'
import { toUiDays, toUiPlans } from './api/mappers'
import { downloadJson } from './api/download'
import { useTripSync } from './api/tripSync'
import { AuthPage } from './components/AuthPage'
import { AccountPage } from './components/AccountPage'
import { HomePage } from './components/HomePage'
import { LegalPage } from './components/LegalPage'
import { LiveMode } from './components/LiveMode'
import { PlansPage } from './components/PlansPage'
import { TripListPage } from './components/TripListPage'
import { VerifyEmailPage } from './components/VerifyEmailPage'
import { ResetPasswordPage } from './components/ResetPasswordPage'
import { LoadingDirector, ToastStack } from './components/Ui'
import { Workspace } from './components/Workspace'
import { initialDays } from './data'
import type { DayPlan, PlanOption, Screen, ToastMessage } from './types'
import './styles.css'

const STORAGE_KEY = 'trip-director-demo-v1'
const DEMO_ENABLED = import.meta.env.VITE_DEMO_ENABLED !== 'false'
const screenPaths: Record<Screen, string> = {
  home: '/',
  plans: '/plans',
  workspace: '/studio',
  live: '/live',
  privacy: '/privacy',
  terms: '/terms',
  auth: '/login',
  trips: '/trips',
  verify: '/verify-email',
  reset: '/reset-password',
  account: '/account',
}

function screenFromLocation(): Screen {
  const entry = Object.entries(screenPaths).find(([, path]) => path === window.location.pathname)
  return (entry?.[0] as Screen | undefined) ?? 'home'
}

function loadDays(): DayPlan[] {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored) return JSON.parse(stored) as DayPlan[]
  } catch {
    // A broken local demo state should never prevent the prototype from opening.
  }
  return initialDays
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      REVISION_CONFLICT: '行程刚被其他成员修改，请重新打开后再试。',
      DESTINATION_REQUIRED: '请先填写目的地。',
      NO_REAL_POIS: '地图服务没有返回可用的真实地点，请调整关键词后重试。',
      GENERATION_SCHEMA_INVALID: '模型返回的结构未通过校验，本次结果已拒绝保存。',
      GENERATION_UNKNOWN_POI: '模型选择了候选范围外的地点，本次结果已拒绝保存。',
      GENERATION_TIME_OVERLAP: '模型返回了时间重叠或跨午夜的安排，本次结果已拒绝保存。',
      TRIP_VERIFICATION_INCOMPLETE: '仍有节点未完成营业、预约或路线核验，暂不能确认行程。',
      PROVIDER_NOT_CONFIGURED: '真实地图或模型服务尚未配置，请完成服务端配置后重试。',
      MAP_PROVIDER_NOT_CONFIGURED: '地图服务尚未配置，暂时不能检索真实地点。',
      MODEL_PROVIDER_NOT_CONFIGURED: '模型服务尚未配置，暂时不能生成方案。',
      MAP_PROVIDER_INVALID_RESPONSE: '地图服务返回了无法识别的数据，本次生成已停止。',
      MODEL_PROVIDER_INVALID_RESPONSE: '模型服务返回了无法识别的数据，本次生成已停止。',
      EMAIL_NOT_VERIFIED: '邮箱尚未验证，请先完成邮件验证。',
      EMAIL_DELIVERY_FAILED: '验证邮件暂未送达，请稍后重发。',
      GENERATION_QUOTA_EXCEEDED: '当前生成额度已用完，请在额度恢复后再试。',
    }
    return messages[error.code] ?? error.message
  }
  return '服务暂时不可用，请稍后重试。'
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(screenFromLocation)
  const [selectedPlan, setSelectedPlan] = useState('balanced')
  const [days, setDays] = useState<DayPlan[]>(loadDays)
  const [loading, setLoading] = useState(false)
  const [loadingMode, setLoadingMode] = useState<'demo' | 'real'>('demo')
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [user, setUser] = useState<User | null>(null)
  const [authChecking, setAuthChecking] = useState(!DEMO_ENABLED)
  const [authError, setAuthError] = useState<string | null>(null)
  const [pendingBrief, setPendingBrief] = useState<TripBrief | null>(null)
  const [activeTrip, setActiveTrip] = useState<TripDetails | null>(null)
  const [realPlanOptions, setRealPlanOptions] = useState<PlanOption[]>([])
  const [realMembers, setRealMembers] = useState<TripMember[]>([])
  const [realVotes, setRealVotes] = useState<TripVote[]>([])

  const navigate = (next: Screen, replace = false) => {
    if (replace) window.history.replaceState({}, '', screenPaths[next])
    else window.history.pushState({}, '', screenPaths[next])
    setScreen(next)
  }

  useEffect(() => {
    const handlePopState = () => setScreen(screenFromLocation())
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [screen])

  useEffect(() => {
    if (activeTrip) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(days))
    } catch {
      // Storage may be disabled; in-memory demo interactions still work.
    }
  }, [activeTrip, days])

  useEffect(() => {
    const initialScreen = screenFromLocation()
    if (initialScreen === 'verify' || initialScreen === 'reset') {
      setAuthChecking(false)
      return
    }
    if (DEMO_ENABLED && initialScreen !== 'auth' && initialScreen !== 'trips') {
      setAuthChecking(false)
      return
    }
    let active = true
    setAuthChecking(true)
    apiClient.me()
      .then((result) => {
        if (!active) return
        setUser(result.user)
        if (initialScreen === 'auth' || initialScreen === 'trips' || !DEMO_ENABLED) navigate('trips', true)
      })
      .catch((error: unknown) => {
        if (!active) return
        setUser(null)
        if (error instanceof ApiError && error.status !== 401) setAuthError(errorMessage(error))
        if (initialScreen === 'trips' || !DEMO_ENABLED) navigate('auth', true)
      })
      .finally(() => {
        if (active) setAuthChecking(false)
      })
    return () => { active = false }
  }, [])

  const notify = (title: string, detail?: string) => {
    const id = Date.now() + Math.random()
    setToasts((items) => [...items.slice(-2), { id, title, detail }])
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200)
  }

  const { saveState, hasPendingChanges, queueDaysSave, reload, retry, flush } = useTripSync({
    activeTrip,
    onTripChange: setActiveTrip,
    onRemoteDays: setDays,
    onPlansChange: setRealPlanOptions,
    notify,
    onCollaborationChange: () => {
      if (activeTrip) void loadCollaboration(activeTrip.id).catch(() => undefined)
    },
  })

  const ensureSafeTripTransition = async () => {
    if (!activeTrip || (!hasPendingChanges && saveState !== 'saving')) return true
    if (saveState === 'error' || saveState === 'conflict') {
      return window.confirm('当前行程仍有未保存修改。是否明确放弃这些修改并继续？取消可留在当前页面重试保存。')
    }
    if (!window.confirm('当前行程有未保存修改。是否先尝试保存，再继续切换？')) return false
    const saved = await flush()
    if (saved) return true
    notify('修改仍未保存', '你可以取消切换并重试，或明确放弃本地修改。')
    return window.confirm('云端保存仍未成功。是否放弃本地修改并继续？')
  }

  const updateDays = (nextDays: DayPlan[]) => {
    if (activeTrip && activeTrip.role !== 'owner' && activeTrip.role !== 'editor') {
      notify('当前账号没有编辑权限', '只读或投票成员不能修改行程。')
      return
    }
    setDays(nextDays)
    queueDaysSave(nextDays)
  }

  useEffect(() => {
    if (!hasPendingChanges) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [hasPendingChanges])

  const continueDemo = async () => {
    if (!await ensureSafeTripTransition()) return
    setActiveTrip(null)
    setRealPlanOptions([])
    setRealMembers([])
    setRealVotes([])
    setDays(loadDays())
    navigate('home')
  }

  const openDemo = async () => {
    if (!await ensureSafeTripTransition()) return
    setActiveTrip(null)
    setRealPlanOptions([])
    setRealMembers([])
    setRealVotes([])
    setDays(loadDays())
    navigate('workspace')
  }

  const createAndGenerate = async (brief: TripBrief) => {
    if (!await ensureSafeTripTransition()) return
    let created: TripDetails | null = null
    setLoadingMode('real')
    setLoading(true)
    try {
      const result = await apiClient.createTrip(brief)
      created = result.trip
      setActiveTrip(created)
      const generated = await apiClient.generatePlans(created.id, {
        expectedRevision: created.revision,
        destination: brief.destination ?? '泉州',
        keywords: brief.interests ?? [],
      })
      const nextTrip = { ...created, plans: generated.plans, revision: generated.revision }
      setActiveTrip(nextTrip)
      setRealPlanOptions(toUiPlans(generated.plans))
      setSelectedPlan(generated.plans[0]?.id ?? '')
      navigate('plans')
      notify('真实方案已生成', `本次使用 ${generated.candidateCount} 个真实候选地点，AI 结果已通过结构校验。`)
    } catch (error) {
      notify(created ? '需求已保存，但方案生成失败' : '暂时无法创建行程', errorMessage(error))
      if (created) navigate('trips')
    } finally {
      setLoading(false)
    }
  }

  const generateExistingTrip = async (trip: TripDetails) => {
    setLoadingMode('real')
    setLoading(true)
    try {
      const generated = await apiClient.generatePlans(trip.id, {
        expectedRevision: trip.revision,
        destination: trip.brief.destination ?? '泉州',
        keywords: trip.brief.preferences ?? [],
      })
      setActiveTrip({ ...trip, plans: generated.plans, revision: generated.revision })
      setRealPlanOptions(toUiPlans(generated.plans))
      setSelectedPlan(generated.plans[0]?.id ?? '')
      navigate('plans')
    } catch (error) {
      notify('方案生成失败', errorMessage(error))
      navigate('trips')
    } finally {
      setLoading(false)
    }
  }

  const generate = (brief: TripBrief) => {
    if (DEMO_ENABLED && !user) {
      setLoadingMode('demo')
      setLoading(true)
      window.setTimeout(() => {
        setLoading(false)
        navigate('plans')
      }, 1350)
      return
    }
    if (!user) {
      setPendingBrief(brief)
      navigate('auth')
      notify('登录后继续生成', '你的需求会保留在本次页面会话中。')
      return
    }
    void createAndGenerate(brief)
  }

  async function loadCollaboration(tripId: string) {
    const [memberResult, voteResult] = await Promise.all([apiClient.getMembers(tripId), apiClient.getVotes(tripId)])
    setRealMembers(memberResult.members)
    setRealVotes(voteResult.votes)
  }

  const inviteRealMember = async (email: string, role: InviteRole) => {
    if (!activeTrip) throw new Error('请先打开一个云端行程。')
    if (hasPendingChanges || saveState === 'saving') throw new Error('请先等待当前行程修改保存完成，再进行协作操作。')
    try {
      const result = await apiClient.inviteMember(activeTrip.id, email, role, activeTrip.revision)
      setActiveTrip({ ...activeTrip, revision: result.revision })
      setRealMembers((items) => [...items.filter((item) => item.userId !== result.member.userId), result.member])
      notify('成员已加入行程', `${result.member.displayName} 现在拥有${role === 'editor' ? '编辑' : role === 'voter' ? '投票' : '只读'}权限。`)
    } catch (error) {
      throw new Error(errorMessage(error))
    }
  }

  const removeRealMember = async (userId: string) => {
    if (!activeTrip) throw new Error('请先打开一个云端行程。')
    if (hasPendingChanges || saveState === 'saving') throw new Error('请先等待当前行程修改保存完成，再进行协作操作。')
    try {
      const result = await apiClient.removeMember(activeTrip.id, userId, activeTrip.revision)
      setActiveTrip({ ...activeTrip, revision: result.revision })
      setRealMembers((items) => items.filter((item) => item.userId !== userId))
      notify('成员已移除', '该账号已失去此行程的访问权限。')
    } catch (error) {
      throw new Error(errorMessage(error))
    }
  }

  const voteForActivity = async (activityId: string, value: VoteValue) => {
    if (!activeTrip) throw new Error('请先打开一个云端行程。')
    if (hasPendingChanges || saveState === 'saving') throw new Error('请先等待当前行程修改保存完成，再进行协作操作。')
    try {
      const result = await apiClient.castVote(activeTrip.id, activityId, value, activeTrip.revision)
      setActiveTrip({ ...activeTrip, revision: result.revision })
      const voteResult = await apiClient.getVotes(activeTrip.id)
      setRealVotes(voteResult.votes)
      notify('投票已保存', '其他成员刷新或同步后即可看到最新结果。')
    } catch (error) {
      throw new Error(errorMessage(error))
    }
  }

  const exportRealTrip = async (id: string) => {
    try {
      const data = await apiClient.exportTrip(id)
      downloadJson(data, `travel-director-trip-${id}-${new Date().toISOString().slice(0, 10)}.json`)
      notify('行程导出已开始', '文件包含 AI 辅助标识，不包含其他成员邮箱或会话信息。')
    } catch (error) {
      notify('行程导出失败', errorMessage(error))
    }
  }

  const deleteRealTrip = async (id: string) => {
    if (!await ensureSafeTripTransition()) throw new Error('仍有未保存修改，删除操作已取消。')
    try {
      const result = await apiClient.getTrip(id)
      if (result.trip.role !== 'owner') throw new Error('只有行程所有者可以删除。')
      await apiClient.deleteTrip(id, result.trip.revision, 'DELETE')
      if (activeTrip?.id === id) {
        setActiveTrip(null)
        setRealPlanOptions([])
        setRealMembers([])
        setRealVotes([])
        setDays(initialDays)
      }
      notify('行程已永久删除', '相关成员、投票、生成任务和执行进度已一并删除。')
    } catch (error) {
      notify('行程删除失败', errorMessage(error))
      throw error
    }
  }

  const openRealTrip = async (id: string) => {
    if (!await ensureSafeTripTransition()) return
    setLoadingMode('real')
    setLoading(true)
    try {
      const result = await apiClient.getTrip(id)
      const trip = result.trip
      setActiveTrip(trip)
      setRealPlanOptions(toUiPlans(trip.plans))
      setSelectedPlan(trip.selectedPlanId ?? trip.plans[0]?.id ?? '')
      if (trip.days.length > 0) {
        await loadCollaboration(trip.id)
        setDays(toUiDays(trip.days, trip.brief.destination))
        navigate('workspace')
      } else if (trip.plans.length > 0) {
        navigate('plans')
      } else {
        await generateExistingTrip(trip)
      }
    } catch (error) {
      notify('暂时无法打开行程', errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  const enterWorkspace = async () => {
    if (!activeTrip) {
      navigate('workspace')
      return
    }
    setLoadingMode('real')
    setLoading(true)
    try {
      const result = await apiClient.selectPlan(activeTrip.id, selectedPlan, activeTrip.revision)
      setActiveTrip({ ...result.trip, role: result.trip.role ?? activeTrip.role })
      await loadCollaboration(result.trip.id)
      setDays(toUiDays(result.trip.days, result.trip.brief.destination))
      navigate('workspace')
    } catch (error) {
      notify('暂时无法选择方案', errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  const confirmRealTrip = async () => {
    if (!activeTrip) throw new Error('请先打开一个云端行程。')
    if (hasPendingChanges || saveState === 'saving') throw new Error('请先等待当前修改保存完成。')
    try {
      const result = await apiClient.updateTripStatus(activeTrip.id, 'confirmed', activeTrip.revision)
      setActiveTrip({ ...result.trip, role: result.trip.role ?? activeTrip.role })
      notify('行程已确认', '后续如修改日程，会重新进入待确认状态。')
    } catch (error) {
      throw new Error(errorMessage(error))
    }
  }

  const authSuccess = async (nextUser: User) => {
    if (activeTrip && user?.id !== nextUser.id && !await ensureSafeTripTransition()) return
    setUser(nextUser)
    setAuthError(null)
    const brief = pendingBrief
    setPendingBrief(null)
    if (brief) await createAndGenerate(brief)
    else navigate('trips')
  }

  const logout = async () => {
    if (!await ensureSafeTripTransition()) return
    await apiClient.logout()
    setUser(null)
    setActiveTrip(null)
    setRealPlanOptions([])
    setRealMembers([])
    setRealVotes([])
    setDays(initialDays)
    navigate('auth')
  }

  const openAccount = async () => {
    if (user) {
      navigate('trips')
      return
    }
    setAuthChecking(true)
    setAuthError(null)
    try {
      const result = await apiClient.me()
      setUser(result.user)
      navigate('trips')
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401) setAuthError(errorMessage(error))
      navigate('auth')
    } finally {
      setAuthChecking(false)
    }
  }
  const isReal = Boolean(activeTrip)

  return (
    <>
      {authChecking && <div className="app-loading" role="status"><span className="mini-spinner" />正在恢复账号会话…</div>}
      {!authChecking && screen === 'home' && <HomePage onGenerate={generate} onOpenDemo={openDemo} onOpenLegal={navigate} onOpenAccount={openAccount} demoEnabled={DEMO_ENABLED} />}
      {!authChecking && screen === 'plans' && <PlansPage selectedPlan={selectedPlan} onSelect={setSelectedPlan} onEnter={() => void enterWorkspace()} onBack={() => navigate('home')} planOptions={isReal ? realPlanOptions : undefined} isReal={isReal} destination={activeTrip?.brief.destination} />}
      {!authChecking && screen === 'workspace' && <Workspace days={days} setDays={updateDays} onBack={() => navigate(isReal ? 'plans' : 'home')} onLive={() => navigate('live')} notify={notify} isReal={isReal} tripTitle={activeTrip?.title} destination={activeTrip?.brief.destination} travelerCount={activeTrip?.brief.travelerCount} budgetTotal={activeTrip?.brief.budgetTotal} realMembers={realMembers} votes={realVotes} currentUserId={user?.id} currentUserRole={activeTrip?.role} onInviteMember={isReal ? inviteRealMember : undefined} onRemoveMember={isReal ? removeRealMember : undefined} onVote={isReal ? voteForActivity : undefined} saveState={saveState} onRefresh={() => void reload()} onRetry={() => void retry()} tripStatus={activeTrip?.status} tripId={activeTrip?.id} tripRevision={activeTrip?.revision} onConfirmTrip={isReal ? confirmRealTrip : undefined} />}
      {!authChecking && screen === 'live' && <LiveMode days={days} setDays={updateDays} onBack={() => navigate('workspace')} notify={notify} isReal={isReal} travelerCount={activeTrip?.brief.travelerCount} budgetTotal={activeTrip?.brief.budgetTotal} canEdit={!isReal || activeTrip?.role === 'owner' || activeTrip?.role === 'editor'} destination={activeTrip?.brief.destination} memberCount={isReal ? realMembers.length : undefined} tripId={activeTrip?.id} tripStatus={activeTrip?.status} />}
      {!authChecking && (screen === 'privacy' || screen === 'terms') && <LegalPage page={screen} onBack={() => navigate('home')} />}
      {!authChecking && screen === 'verify' && <VerifyEmailPage onSuccess={authSuccess} onGoLogin={() => navigate('auth')} />}
      {!authChecking && screen === 'reset' && <ResetPasswordPage onGoLogin={() => navigate('auth')} />}
      {!authChecking && screen === 'account' && user && <AccountPage user={user} onBack={() => navigate('trips')} onDeleted={() => { setUser(null); setActiveTrip(null); setRealPlanOptions([]); setRealMembers([]); setRealVotes([]); setDays(initialDays); navigate('auth'); notify('账号已注销', '你的账号与拥有的行程已删除。') }} />}
      {!authChecking && screen === 'auth' && <>
        {authError && <div className="auth-service-error" role="alert">{authError}</div>}
        <AuthPage onSuccess={authSuccess} onContinueDemo={DEMO_ENABLED ? continueDemo : undefined} onForgotPassword={() => navigate('reset')} />
      </>}
      {!authChecking && screen === 'trips' && user && <TripListPage user={user} onLogout={logout} onOpenTrip={(id) => void openRealTrip(id)} onCreateTrip={(brief) => createAndGenerate(brief ?? { destination: '泉州' })} onContinueDemo={DEMO_ENABLED ? openDemo : undefined} onOpenAccountSettings={async () => { if (await ensureSafeTripTransition()) navigate('account') }} onExportTrip={exportRealTrip} onDeleteTrip={deleteRealTrip} />}
      {loading && <LoadingDirector realMode={loadingMode === 'real'} />}
      <ToastStack toasts={toasts} />
    </>
  )
}
