import type { ActivityKind } from '../types'

export interface User {
  id: string
  email: string
  displayName: string
}

export interface TripBrief {
  prompt?: string
  origin?: string
  destination?: string
  startDate?: string
  endDate?: string
  travelers?: number
  budget?: number
  interests?: string[]
  constraints?: Record<string, unknown>
}

export interface ServerTripBrief {
  origin?: string
  destination?: string
  startDate?: string
  endDate?: string
  travelerCount?: number
  budgetTotal?: number
  currency?: string
  preferences?: string[]
  constraints?: Record<string, unknown>
}

export interface ApiActivity {
  id: string
  poiId?: string | null
  title: string
  kind: ActivityKind
  time: string
  durationMinutes: number
  costAmount: number | null
  costStatus?: 'unknown' | 'estimated' | 'confirmed'
  locationText: string
  longitude?: number
  latitude?: number
  travelFromPrevious?: {
    distanceMeters: number
    durationSeconds: number
    source: string
    status: 'verified' | 'unverified' | 'not_applicable'
  }
  verificationStatus?: 'unverified' | 'verified'
  openingHoursText?: string
  verificationSource?: string
  locked: boolean
  position: number
  planB?: Record<string, unknown>
}

export interface ApiDay {
  id: string
  date?: string
  dayIndex?: number
  theme: string
  activities: ApiActivity[]
}

export interface ApiPlan {
  id: string
  name: string
  description: string
  days: ApiDay[]
  scheduleAdjusted?: boolean
  routingStatus?: 'verified' | 'unverified'
  adjustedActivityIds?: string[]
}

export interface TripSummary {
  id: string
  title: string
  status: string
  updatedAt: string
  destination?: string
  startDate?: string
  endDate?: string
}

export interface TripDetails extends TripSummary {
  ownerId: string
  brief: ServerTripBrief
  days: ApiDay[]
  plans: ApiPlan[]
  selectedPlanId: string | null
  revision: number
  createdAt: string
  role?: TripRole
}

export type TripRole = 'owner' | 'editor' | 'voter' | 'viewer'
export type InviteRole = Exclude<TripRole, 'owner'>
export type VoteValue = 'must' | 'like' | 'neutral' | 'dislike'

export interface TripMember {
  userId: string
  email: string
  displayName: string
  role: TripRole
  joinedAt: string
}

export interface TripVote {
  activityId: string
  userId: string
  value: VoteValue
  updatedAt: string
}

export interface TripEvent {
  id: string
  actorId: string
  type: string
  payload: Record<string, unknown>
  revision: number
  createdAt: string
}

export type GenerationJobStatus = 'queued' | 'running' | 'succeeded' | 'failed'

export interface GenerationJob {
  id: string
  tripId: string
  idempotencyKey: string
  status: GenerationJobStatus
  expectedRevision: number
  planIds: string[]
  revision: number | null
  candidateCount: number | null
  error: string | null
  attemptCount: number
}

export interface GenerationResult {
  plans: ApiPlan[]
  revision: number
  candidateCount: number
}

export interface TripProgress {
  activityId: string
  completedAt: string | null
}

export interface LoginInput {
  email: string
  password: string
}

export interface RegisterInput extends LoginInput {
  inviteCode: string
  displayName: string
}

export interface RequestControl {
  signal?: AbortSignal
  timeoutMs?: number
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'signal'> {
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export const DEFAULT_API_TIMEOUT_MS = 15_000

const viteEnv = (import.meta as unknown as {
  env?: { VITE_API_BASE_URL?: string }
}).env
const API_BASE_URL = viteEnv?.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ?? ''

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function fallbackMessage(status: number) {
  if (status === 400) return '请求内容有误，请检查后重试。'
  if (status === 401) return '登录状态已失效，请重新登录。'
  if (status === 403) return '你没有执行此操作的权限。'
  if (status === 404) return '请求的内容不存在或已被移除。'
  if (status === 409) return '当前内容发生冲突，请刷新后重试。'
  if (status === 429) return '操作过于频繁，请稍后再试。'
  if (status >= 500) return '服务暂时不可用，请稍后重试。'
  return `请求失败（${status}）。`
}

function errorDetails(payload: unknown, status: number) {
  if (!isRecord(payload)) {
    return { code: `HTTP_${status}`, message: fallbackMessage(status) }
  }

  const nestedError = isRecord(payload.error) ? payload.error : null
  const rawCode = nestedError?.code ?? payload.code
  const rawMessage = nestedError?.message
    ?? payload.message
    ?? (typeof payload.error === 'string' ? payload.error : undefined)

  return {
    code: typeof rawCode === 'string' && rawCode.trim() ? rawCode : `HTTP_${status}`,
    message: typeof rawMessage === 'string' && rawMessage.trim() ? rawMessage : fallbackMessage(status),
  }
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text.trim()) return null

  try {
    return JSON.parse(text) as unknown
  } catch {
    if (response.ok) {
      throw new ApiError(response.status, 'INVALID_JSON', '服务器返回了无法解析的数据。')
    }
    return null
  }
}

function apiUrl(path: string) {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new ApiError(0, 'INVALID_API_PATH', 'API 请求路径无效。')
  }
  return `${API_BASE_URL}${path}`
}

export function apiAssetUrl(path: string) {
  return apiUrl(path)
}

/**
 * JSON-only API request. Authentication is handled by the browser's HttpOnly
 * session cookie; credentials and invite codes are never persisted or logged.
 */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const {
    body,
    signal: externalSignal,
    timeoutMs = DEFAULT_API_TIMEOUT_MS,
    headers: providedHeaders,
    ...init
  } = options
  const controller = new AbortController()
  let timedOut = false

  const abortFromOutside = () => controller.abort(externalSignal?.reason)
  if (externalSignal?.aborted) abortFromOutside()
  else externalSignal?.addEventListener('abort', abortFromOutside, { once: true })

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, Math.max(1, timeoutMs))

  const headers = new Headers(providedHeaders)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  try {
    const response = await fetch(apiUrl(path), {
      ...init,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    const payload = await parseJson(response)

    if (!response.ok) {
      const details = errorDetails(payload, response.status)
      throw new ApiError(response.status, details.code, details.message)
    }

    return payload as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (controller.signal.aborted) {
      if (timedOut) {
        throw new ApiError(0, 'TIMEOUT', '请求超时，请检查网络后重试。')
      }
      throw new ApiError(0, 'ABORTED', '请求已取消。')
    }
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接服务器，请检查网络后重试。')
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', abortFromOutside)
  }
}

interface StoredGeneration {
  key: string
  jobId?: string
}

const generationMemory = new Map<string, StoredGeneration>()

function readGeneration(key: string): StoredGeneration | null {
  try {
    const value = window.sessionStorage.getItem(key)
    if (value) return JSON.parse(value) as StoredGeneration
  } catch {
    // Fall back to the in-memory tab state when storage is unavailable.
  }
  return generationMemory.get(key) ?? null
}

function writeGeneration(key: string, value: StoredGeneration) {
  generationMemory.set(key, value)
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // The random idempotency key remains available in memory for this page.
  }
}

function clearGeneration(key: string) {
  generationMemory.delete(key)
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    // No further cleanup is needed when browser storage is unavailable.
  }
}

function newIdempotencyKey() {
  return globalThis.crypto?.randomUUID?.() ?? `generation-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export const apiClient = {
  register(input: RegisterInput, options: RequestControl = {}) {
    return apiRequest<{ verificationRequired: true; email: string }>('/api/auth/register', {
      ...options,
      method: 'POST',
      body: input,
    })
  },

  verifyEmail(userId: string, token: string, options: RequestControl = {}) {
    return apiRequest<{ user: User }>('/api/auth/verify-email', {
      ...options,
      method: 'POST',
      body: { userId, token },
    })
  },

  resendVerification(email: string, options: RequestControl = {}) {
    return apiRequest<{ accepted: true }>('/api/auth/resend-verification', {
      ...options,
      method: 'POST',
      body: { email },
    })
  },

  forgotPassword(email: string, options: RequestControl = {}) {
    return apiRequest<{ accepted: true }>('/api/auth/forgot-password', {
      ...options, method: 'POST', body: { email },
    })
  },

  resetPassword(userId: string, token: string, newPassword: string, options: RequestControl = {}) {
    return apiRequest<{ ok: true }>('/api/auth/reset-password', {
      ...options, method: 'POST', body: { userId, token, newPassword },
    })
  },

  login(input: LoginInput, options: RequestControl = {}) {
    return apiRequest<{ user: User }>('/api/auth/login', {
      ...options,
      method: 'POST',
      body: input,
    })
  },

  logout(options: RequestControl = {}) {
    return apiRequest<{ ok: true }>('/api/auth/logout', {
      ...options,
      method: 'POST',
    })
  },

  me(options: RequestControl = {}) {
    return apiRequest<{ user: User }>('/api/auth/me', {
      ...options,
      method: 'GET',
    })
  },

  listTrips(options: RequestControl = {}) {
    return apiRequest<{ trips: TripSummary[] }>('/api/trips', {
      ...options,
      method: 'GET',
    })
  },

  createTrip(brief: TripBrief, options: RequestControl = {}) {
    const constraints = brief.constraints || brief.prompt
      ? { ...brief.constraints, ...(brief.prompt ? { naturalLanguage: brief.prompt } : {}) }
      : undefined
    const serverBrief: ServerTripBrief = {
      origin: brief.origin,
      destination: brief.destination,
      startDate: brief.startDate,
      endDate: brief.endDate,
      travelerCount: brief.travelers,
      budgetTotal: brief.budget,
      preferences: brief.interests,
      constraints,
    }
    return apiRequest<{ trip: TripDetails }>('/api/trips', {
      ...options,
      method: 'POST',
      body: { title: brief.destination ? `${brief.destination}旅行` : '未命名旅行', brief: serverBrief },
    })
  },

  getTrip(id: string, options: RequestControl = {}) {
    return apiRequest<{ trip: TripDetails }>(`/api/trips/${encodeURIComponent(id)}`, { ...options, method: 'GET' })
  },

  async generatePlans(id: string, input: { expectedRevision: number; destination?: string; keywords?: string[]; idempotencyKey?: string }, options: RequestControl = {}): Promise<GenerationResult> {
    const storageKey = `trip-director-generation:${id}:${input.expectedRevision}`
    const stored = readGeneration(storageKey)
    const idempotencyKey = input.idempotencyKey ?? stored?.key ?? newIdempotencyKey()
    writeGeneration(storageKey, { key: idempotencyKey, jobId: stored?.key === idempotencyKey ? stored.jobId : undefined })
    const deadline = Date.now() + (options.timeoutMs ?? 120_000)

    let job: GenerationJob
    const current = readGeneration(storageKey)
    if (current?.jobId) {
      job = (await apiRequest<{ job: GenerationJob }>(`/api/generation-jobs/${encodeURIComponent(current.jobId)}`, {
        method: 'GET', signal: options.signal, timeoutMs: 15_000,
      })).job
    } else {
      job = (await apiRequest<{ job: GenerationJob }>(`/api/trips/${encodeURIComponent(id)}/generate`, {
        method: 'POST',
        body: { ...input, idempotencyKey },
        signal: options.signal,
        timeoutMs: 15_000,
      })).job
      writeGeneration(storageKey, { key: idempotencyKey, jobId: job.id })
    }

    while (job.status === 'queued' || job.status === 'running') {
      if (Date.now() >= deadline) throw new ApiError(0, 'TIMEOUT', '生成任务仍在运行，稍后重试会恢复同一任务，不会重复扣费。')
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new ApiError(0, 'TIMEOUT', '生成任务仍在运行，稍后重试会恢复同一任务，不会重复扣费。')
      job = (await apiRequest<{ job: GenerationJob }>(`/api/generation-jobs/${encodeURIComponent(job.id)}`, {
        method: 'GET', signal: options.signal, timeoutMs: Math.min(15_000, remaining),
      })).job
    }

    if (job.status === 'failed') {
      clearGeneration(storageKey)
      throw new ApiError(422, job.error ?? 'GENERATION_FAILED', '生成任务未能完成，请调整需求后重试。')
    }
    const result = await apiRequest<{ trip: TripDetails }>(`/api/trips/${encodeURIComponent(id)}`, {
      method: 'GET', signal: options.signal, timeoutMs: 15_000,
    })
    clearGeneration(storageKey)
    return {
      plans: result.trip.plans,
      revision: job.revision ?? result.trip.revision,
      candidateCount: job.candidateCount ?? 0,
    }
  },

  selectPlan(id: string, planId: string, expectedRevision: number, options: RequestControl = {}) {
    return apiRequest<{ trip: TripDetails }>(`/api/trips/${encodeURIComponent(id)}/plan-selection`, {
      ...options,
      method: 'POST',
      body: { planId, expectedRevision },
    })
  },

  updateTripStatus(id: string, status: 'draft' | 'planning' | 'confirmed' | 'archived', expectedRevision: number, options: RequestControl = {}) {
    return apiRequest<{ trip: TripDetails }>(`/api/trips/${encodeURIComponent(id)}`, {
      ...options,
      method: 'PATCH',
      body: { status, expectedRevision },
    })
  },

  updateTripDays(id: string, days: ApiDay[], expectedRevision: number, options: RequestControl = {}) {
    return apiRequest<{ trip: TripDetails }>(`/api/trips/${encodeURIComponent(id)}`, {
      ...options,
      method: 'PATCH',
      body: { days, expectedRevision },
    })
  },

  exportAccount(options: RequestControl = {}) {
    return apiRequest<Record<string, unknown>>('/api/account/export', { ...options, method: 'GET' })
  },

  deleteAccount(currentPassword: string, options: RequestControl = {}) {
    return apiRequest<{ deleted: true }>('/api/account', {
      ...options, method: 'DELETE', body: { currentPassword, confirmation: 'DELETE ACCOUNT' },
    })
  },

  exportTrip(id: string, options: RequestControl = {}) {
    return apiRequest<Record<string, unknown>>(`/api/trips/${encodeURIComponent(id)}/export`, { ...options, method: 'GET' })
  },

  deleteTrip(id: string, expectedRevision: number, confirmation: string, options: RequestControl = {}) {
    return apiRequest<{ deleted: true }>(`/api/trips/${encodeURIComponent(id)}`, {
      ...options, method: 'DELETE', body: { expectedRevision, confirmation },
    })
  },

  getProgress(id: string, options: RequestControl = {}) {
    return apiRequest<{ progress: TripProgress[] }>(`/api/trips/${encodeURIComponent(id)}/progress`, { ...options, method: 'GET' })
  },

  setProgress(id: string, activityId: string, completed: boolean, options: RequestControl = {}) {
    return apiRequest<{ progress: TripProgress }>(`/api/trips/${encodeURIComponent(id)}/progress`, {
      ...options, method: 'PUT', body: { activityId, completed },
    })
  },

  getTripEvents(id: string, afterId = 0, options: RequestControl = {}) {
    return apiRequest<{ events: TripEvent[]; latestRevision?: number }>(`/api/trips/${encodeURIComponent(id)}/events?afterId=${encodeURIComponent(afterId)}`, {
      ...options,
      method: 'GET',
    })
  },

  getMembers(id: string, options: RequestControl = {}) {
    return apiRequest<{ members: TripMember[] }>(`/api/trips/${encodeURIComponent(id)}/members`, { ...options, method: 'GET' })
  },

  inviteMember(id: string, email: string, role: InviteRole, expectedRevision: number, options: RequestControl = {}) {
    return apiRequest<{ member: TripMember; revision: number }>(`/api/trips/${encodeURIComponent(id)}/members`, {
      ...options,
      method: 'POST',
      body: { email, role, expectedRevision },
    })
  },

  removeMember(id: string, userId: string, expectedRevision: number, options: RequestControl = {}) {
    return apiRequest<{ removed: true; revision: number }>(`/api/trips/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, {
      ...options,
      method: 'DELETE',
      body: { expectedRevision },
    })
  },

  getVotes(id: string, options: RequestControl = {}) {
    return apiRequest<{ votes: TripVote[] }>(`/api/trips/${encodeURIComponent(id)}/votes`, { ...options, method: 'GET' })
  },

  castVote(id: string, activityId: string, value: VoteValue, expectedRevision: number, options: RequestControl = {}) {
    return apiRequest<{ vote: { activityId: string; value: VoteValue }; revision: number }>(`/api/trips/${encodeURIComponent(id)}/votes`, {
      ...options,
      method: 'PUT',
      body: { activityId, value, expectedRevision },
    })
  },
}
