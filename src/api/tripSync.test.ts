import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DayPlan, PlanOption } from '../types'
import { ApiError } from './client'
import type { ApiDay, TripDetails } from './client'
import { TripSyncCoordinator } from './tripSync'
import type { TripSyncApi, TripSyncCallbacks } from './tripSync'

function makeTrip(id = 'trip-a', revision = 1, days: ApiDay[] = []): TripDetails {
  const timestamp = '2026-12-16T00:00:00.000Z'
  return {
    id,
    ownerId: 'owner-a',
    title: `${id} title`,
    status: 'planning',
    updatedAt: timestamp,
    createdAt: timestamp,
    brief: { destination: '泉州' },
    days,
    plans: [],
    selectedPlanId: null,
    revision,
    role: 'owner',
  }
}

function uiDays(version: string): DayPlan[] {
  return [{
    id: version,
    label: '第 1 天',
    date: '2027-01-01',
    weekday: '周五',
    theme: version,
    activities: [],
  }]
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

async function settle() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve()
}

function makeApi() {
  const updateTripDays = vi.fn<TripSyncApi['updateTripDays']>()
  updateTripDays.mockImplementation(async (id, days, expectedRevision) => ({
    trip: makeTrip(id, expectedRevision + 1, days),
  }))
  const getTrip = vi.fn<TripSyncApi['getTrip']>()
  getTrip.mockImplementation(async (id) => ({ trip: makeTrip(id, 8) }))
  const getTripEvents = vi.fn<TripSyncApi['getTripEvents']>()
  getTripEvents.mockResolvedValue({ events: [], latestRevision: 1 })
  const api: TripSyncApi = { updateTripDays, getTrip, getTripEvents }
  return { api, updateTripDays, getTrip, getTripEvents }
}

const coordinators: TripSyncCoordinator[] = []

function makeCallbacks(): TripSyncCallbacks & {
  onTripChange: ReturnType<typeof vi.fn<(trip: TripDetails) => void>>
  onRemoteDays: ReturnType<typeof vi.fn<(days: DayPlan[]) => void>>
  onPlansChange: ReturnType<typeof vi.fn<(plans: PlanOption[]) => void>>
  notify: ReturnType<typeof vi.fn<(title: string, detail?: string) => void>>
  onCollaborationChange: ReturnType<typeof vi.fn<() => void>>
} {
  return {
    onTripChange: vi.fn<(trip: TripDetails) => void>(),
    onRemoteDays: vi.fn<(days: DayPlan[]) => void>(),
    onPlansChange: vi.fn<(plans: PlanOption[]) => void>(),
    notify: vi.fn<(title: string, detail?: string) => void>(),
    onCollaborationChange: vi.fn<() => void>(),
  }
}

function makeCoordinator(api = makeApi().api) {
  const callbacks = makeCallbacks()
  const coordinator = new TripSyncCoordinator({
    ...callbacks,
    api,
    debounceMs: 600,
    pollIntervalMs: 5000,
    pollingEnabled: false,
  })
  coordinators.push(coordinator)
  return { coordinator, callbacks }
}

afterEach(() => {
  coordinators.splice(0).forEach((coordinator) => coordinator.destroy())
  vi.useRealTimers()
})

describe('TripSyncCoordinator saves', () => {
  it('debounces continuous edits and saves only the latest full snapshot', async () => {
    vi.useFakeTimers()
    const api = makeApi()
    const { coordinator } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())

    coordinator.queueDaysSave(uiDays('first'))
    await vi.advanceTimersByTimeAsync(300)
    coordinator.queueDaysSave(uiDays('latest'))
    await vi.advanceTimersByTimeAsync(599)
    expect(api.updateTripDays).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(await coordinator.flush()).toBe(true)
    expect(api.updateTripDays).toHaveBeenCalledTimes(1)
    expect(api.updateTripDays.mock.calls[0]?.[1][0]?.id).toBe('latest')
    expect(api.updateTripDays.mock.calls[0]?.[2]).toBe(1)
    expect(coordinator.getSnapshot().saveState).toBe('saved')
  })

  it('serially saves an edit made while another request is in flight using the new revision', async () => {
    const first = deferred<{ trip: TripDetails }>()
    const api = makeApi()
    api.updateTripDays.mockImplementationOnce(() => first.promise)
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())

    coordinator.queueDaysSave(uiDays('first'))
    const flushing = coordinator.flush()
    expect(api.updateTripDays).toHaveBeenCalledTimes(1)
    coordinator.queueDaysSave(uiDays('during-flight'))
    first.resolve({ trip: makeTrip('trip-a', 2) })
    await settle()

    expect(api.updateTripDays).toHaveBeenCalledTimes(2)
    expect(api.updateTripDays.mock.calls[1]?.[1][0]?.id).toBe('during-flight')
    expect(api.updateTripDays.mock.calls[1]?.[2]).toBe(2)
    expect(await flushing).toBe(true)
    expect(callbacks.onTripChange).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 3 }))
    expect(coordinator.getSnapshot()).toMatchObject({ saveState: 'saved', hasPendingChanges: false })
  })

  it('keeps local edits on 409 and only discards them through explicit reload', async () => {
    const api = makeApi()
    api.updateTripDays.mockRejectedValue(new ApiError(409, 'REVISION_CONFLICT', 'stale'))
    const remoteTrip = makeTrip('trip-a', 9, [{ id: 'cloud-day', theme: '云端版本', activities: [] }])
    api.getTrip.mockResolvedValue({ trip: remoteTrip })
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())

    coordinator.queueDaysSave(uiDays('local-important'))
    expect(await coordinator.flush()).toBe(false)
    expect(coordinator.getSnapshot()).toMatchObject({ saveState: 'conflict', hasPendingChanges: true })
    expect(api.getTrip).not.toHaveBeenCalled()
    expect(callbacks.onRemoteDays).not.toHaveBeenCalled()

    await coordinator.reload()
    expect(coordinator.getSnapshot()).toMatchObject({ saveState: 'saved', hasPendingChanges: false, revision: 9 })
    expect(callbacks.onTripChange).toHaveBeenLastCalledWith(remoteTrip)
    expect(callbacks.onRemoteDays).toHaveBeenCalledTimes(1)
    expect(callbacks.onPlansChange).toHaveBeenCalledTimes(1)
  })

  it('ignores a late save response after switching trips', async () => {
    const late = deferred<{ trip: TripDetails }>()
    const api = makeApi()
    api.updateTripDays.mockImplementationOnce(() => late.promise)
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip('trip-a', 1))
    coordinator.queueDaysSave(uiDays('trip-a-edit'))
    const flushing = coordinator.flush()

    coordinator.setActiveTrip(makeTrip('trip-b', 4))
    late.resolve({ trip: makeTrip('trip-a', 2) })
    await flushing
    expect(callbacks.onTripChange).not.toHaveBeenCalled()
    expect(coordinator.getSnapshot()).toMatchObject({ tripId: 'trip-b', revision: 4, saveState: 'saved' })
  })

  it('preserves the existing role when a write response omits it', async () => {
    const api = makeApi()
    api.updateTripDays.mockImplementationOnce(async (id, days, expectedRevision) => ({
      trip: { ...makeTrip(id, expectedRevision + 1, days), role: undefined },
    }))
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip('trip-a', 1))
    coordinator.queueDaysSave(uiDays('role-safe'))
    await coordinator.flush()
    expect(callbacks.onTripChange).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'owner', revision: 2 }))
    expect(coordinator.getSnapshot().saveState).toBe('saved')
  })

  it('retries a non-conflict failure without losing the pending snapshot', async () => {
    const api = makeApi()
    api.updateTripDays.mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'offline'))
    const { coordinator } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())
    coordinator.queueDaysSave(uiDays('retry-me'))
    await coordinator.flush()
    expect(coordinator.getSnapshot()).toMatchObject({ saveState: 'error', hasPendingChanges: true })

    await coordinator.retry()
    expect(api.updateTripDays).toHaveBeenCalledTimes(2)
    expect(api.updateTripDays.mock.calls[1]?.[1][0]?.id).toBe('retry-me')
    expect(coordinator.getSnapshot().saveState).toBe('saved')
  })
})

describe('TripSyncCoordinator polling', () => {
  it('refreshes collaboration only for member or vote events', async () => {
    const api = makeApi()
    api.getTripEvents.mockResolvedValue({
      events: [{ id: '2', actorId: 'member-b', type: 'vote.cast', payload: {}, revision: 1, createdAt: '2026-12-16T00:00:00Z' }],
      latestRevision: 1,
    })
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())
    await coordinator.pollNow()
    expect(callbacks.onCollaborationChange).toHaveBeenCalledTimes(1)
    expect(api.getTrip).not.toHaveBeenCalled()
  })

  it('does not overwrite dirty local state when a newer remote revision arrives', async () => {
    vi.useFakeTimers()
    const api = makeApi()
    api.getTripEvents.mockResolvedValue({
      events: [{ id: '7', actorId: 'other', type: 'trip.updated', payload: {}, revision: 2, createdAt: '2026-12-16T00:00:00Z' }],
      latestRevision: 2,
    })
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())
    coordinator.queueDaysSave(uiDays('dirty'))

    await coordinator.pollNow()
    expect(coordinator.getSnapshot()).toMatchObject({ saveState: 'conflict', hasPendingChanges: true, lastEventId: '7' })
    expect(api.getTrip).not.toHaveBeenCalled()
    expect(callbacks.onRemoteDays).not.toHaveBeenCalled()
  })

  it('applies remote trip, days and plans when clean, but not for an unchanged own revision', async () => {
    const api = makeApi()
    const remoteTrip = makeTrip('trip-a', 2, [{ id: 'remote-day', theme: '远端更新', activities: [] }])
    api.getTrip.mockResolvedValue({ trip: remoteTrip })
    api.getTripEvents.mockResolvedValue({
      events: [{ id: '10', actorId: 'other', type: 'trip.updated', payload: {}, revision: 2, createdAt: '2026-12-16T00:00:00Z' }],
      latestRevision: 2,
    })
    const { coordinator, callbacks } = makeCoordinator(api.api)
    coordinator.setActiveTrip(makeTrip())

    await coordinator.pollNow()
    expect(api.getTrip).toHaveBeenCalledTimes(1)
    expect(callbacks.onTripChange).toHaveBeenCalledWith(remoteTrip)
    expect(callbacks.onRemoteDays).toHaveBeenCalledTimes(1)
    expect(callbacks.onPlansChange).toHaveBeenCalledTimes(1)
    expect(coordinator.getSnapshot()).toMatchObject({ saveState: 'saved', revision: 2 })

    api.getTripEvents.mockResolvedValue({ events: [], latestRevision: 2 })
    await coordinator.pollNow()
    expect(api.getTrip).toHaveBeenCalledTimes(1)
  })
})
