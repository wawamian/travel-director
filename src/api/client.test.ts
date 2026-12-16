import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiClient, apiRequest } from './client'

const fetchMock = vi.fn<typeof fetch>()

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function abortableFetch(_input: RequestInfo | URL, init?: RequestInit) {
  return new Promise<Response>((_resolve, reject) => {
    const rejectAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    if (init?.signal?.aborted) rejectAbort()
    else init?.signal?.addEventListener('abort', rejectAbort, { once: true })
  })
}

describe('ApiError', () => {
  it('retains HTTP status, stable code, message and Error identity', () => {
    const error = new ApiError(401, 'UNAUTHORIZED', '请重新登录')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.name).toBe('ApiError')
    expect(error).toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
      message: '请重新登录',
    })
  })
})

describe('API client', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('logs in with JSON and included credentials without browser storage', async () => {
    const user = { id: 'u1', email: 'lin@example.com', displayName: '小林' }
    fetchMock.mockResolvedValue(jsonResponse({ user }))

    await expect(apiClient.login({ email: user.email, password: 'correct-horse' })).resolves.toEqual({ user })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/auth/login')
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(init?.body))).toEqual({ email: user.email, password: 'correct-horse' })
  })

  it('loads trips with GET and does not invent a JSON request body', async () => {
    const trips = [{ id: 't1', title: '泉州三日', status: 'draft', updatedAt: '2026-12-15T12:00:00Z' }]
    fetchMock.mockResolvedValue(jsonResponse({ trips }))

    await expect(apiClient.listTrips()).resolves.toEqual({ trips })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/trips')
    expect(init?.method).toBe('GET')
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBeUndefined()
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull()
  })

  it('wraps a new trip brief in the agreed request envelope', async () => {
    const trip = { id: 't2', title: '新旅程', status: 'draft', updatedAt: '2026-12-15T12:00:00Z' }
    fetchMock.mockResolvedValue(jsonResponse({ trip }, 201))
    const brief = { destination: '泉州', travelers: 3, budget: 6000 }

    await expect(apiClient.createTrip(brief)).resolves.toEqual({ trip })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/trips')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      title: '泉州旅行',
      brief: {
        destination: '泉州',
        travelerCount: 3,
        budgetTotal: 6000,
        origin: undefined,
        startDate: undefined,
        endDate: undefined,
        preferences: undefined,
        constraints: undefined,
      },
    })
  })

  it('handles email verification registration and token verification contracts', async () => {
    const input = { inviteCode: 'private-invite', email: 'lin@example.com', password: 'a-secure-password', displayName: '小林' }
    fetchMock.mockResolvedValueOnce(jsonResponse({ verificationRequired: true, email: input.email }, 202))
    await expect(apiClient.register(input)).resolves.toEqual({ verificationRequired: true, email: input.email })

    const user = { id: 'u1', email: input.email, displayName: '小林' }
    fetchMock.mockResolvedValueOnce(jsonResponse({ user }))
    await expect(apiClient.verifyEmail('u1', 'one-time-token')).resolves.toEqual({ user })
    const [url, init] = fetchMock.mock.calls[1]
    expect(String(url)).toBe('/api/auth/verify-email')
    expect(JSON.parse(String(init?.body))).toEqual({ userId: 'u1', token: 'one-time-token' })
  })

  it('uses the non-enumerating resend verification endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ accepted: true }, 202))
    await expect(apiClient.resendVerification('lin@example.com')).resolves.toEqual({ accepted: true })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/auth/resend-verification')
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'lin@example.com' })
  })

  it('creates an idempotent generation job and polls until plans are committed', async () => {
    vi.useFakeTimers()
    const baseJob = { id: 'job-1', tripId: 'trip-1', idempotencyKey: 'same-key', expectedRevision: 1, planIds: [], revision: null, candidateCount: null, error: null, attemptCount: 1 }
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ job: { ...baseJob, status: 'queued' } }, 202))
      .mockResolvedValueOnce(jsonResponse({ job: { ...baseJob, status: 'succeeded', planIds: ['plan-a'], revision: 2, candidateCount: 4 } }))
      .mockResolvedValueOnce(jsonResponse({ trip: { id: 'trip-1', plans: [{ id: 'plan-a', name: '方案 A', description: '', days: [] }] } }))

    const request = apiClient.generatePlans('trip-1', { expectedRevision: 1, destination: '泉州', idempotencyKey: 'same-key' })
    await vi.advanceTimersByTimeAsync(1000)
    await expect(request).resolves.toEqual({ plans: [{ id: 'plan-a', name: '方案 A', description: '', days: [] }], revision: 2, candidateCount: 4 })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/trips/trip-1/generate')
    expect(JSON.parse(String(init?.body))).toMatchObject({ idempotencyKey: 'same-key', expectedRevision: 1 })
    expect(String(fetchMock.mock.calls[1][0])).toBe('/api/generation-jobs/job-1')
  })

  it('clears a failed generation key and exposes the public job error', async () => {
    const job = { id: 'job-2', tripId: 'trip-2', idempotencyKey: 'failed-key', status: 'failed', expectedRevision: 1, planIds: [], revision: null, candidateCount: null, error: 'MODEL_PROVIDER_INVALID_RESPONSE', attemptCount: 1 }
    fetchMock.mockResolvedValue(jsonResponse({ job }, 202))
    await expect(apiClient.generatePlans('trip-2', { expectedRevision: 1, idempotencyKey: 'failed-key' })).rejects.toMatchObject({ code: 'MODEL_PROVIDER_INVALID_RESPONSE', status: 422 })
  })

  it('maps API error payloads to one ApiError shape', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: 'INVALID_INVITE', message: '邀请码无效' }, 422))

    await expect(apiClient.register({
      inviteCode: 'not-valid',
      email: 'lin@example.com',
      password: 'a-secure-password',
      displayName: '小林',
    })).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'INVALID_INVITE',
      message: '邀请码无效',
    })
  })

  it('supports nested errors and safe fallbacks for non-JSON failures', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'SESSION_EXPIRED', message: '会话过期' } }, 401))
      .mockResolvedValueOnce(new Response('<html>upstream error</html>', { status: 503 }))

    await expect(apiClient.me()).rejects.toMatchObject({
      status: 401,
      code: 'SESSION_EXPIRED',
      message: '会话过期',
    })
    await expect(apiClient.listTrips()).rejects.toMatchObject({
      status: 503,
      code: 'HTTP_503',
      message: '服务暂时不可用，请稍后重试。',
    })
  })

  it('rejects malformed successful JSON instead of returning invalid data', async () => {
    fetchMock.mockResolvedValue(new Response('not-json', { status: 200 }))
    await expect(apiClient.me()).rejects.toMatchObject({
      status: 200,
      code: 'INVALID_JSON',
    })
  })

  it('converts fetch network failures to a stable error code', async () => {
    fetchMock.mockRejectedValue(new TypeError('socket details must not leak'))
    await expect(apiClient.listTrips()).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      message: '无法连接服务器，请检查网络后重试。',
    })
  })

  it('aborts after the configured timeout', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(abortableFetch)
    const request = apiClient.me({ timeoutMs: 25 })
    const assertion = expect(request).rejects.toMatchObject({
      status: 0,
      code: 'TIMEOUT',
    })

    await vi.advanceTimersByTimeAsync(26)
    await assertion
  })

  it('honours caller cancellation independently of timeout', async () => {
    fetchMock.mockImplementation(abortableFetch)
    const controller = new AbortController()
    const request = apiClient.listTrips({ signal: controller.signal })
    const assertion = expect(request).rejects.toMatchObject({
      status: 0,
      code: 'ABORTED',
    })

    controller.abort()
    await assertion
  })

  it('rejects absolute URLs before fetch can receive session credentials', async () => {
    await expect(apiRequest('https://example.com/private')).rejects.toMatchObject({
      status: 0,
      code: 'INVALID_API_PATH',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
