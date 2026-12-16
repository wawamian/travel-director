import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { DayPlan, PlanOption } from '../types'
import { ApiError, apiClient } from './client'
import type { TripDetails, TripEvent, ApiDay } from './client'
import { toApiDays, toUiDays, toUiPlans } from './mappers'

export type TripSaveState = 'local' | 'saving' | 'saved' | 'error' | 'conflict'

export interface TripSyncApi {
  updateTripDays(id: string, days: ApiDay[], expectedRevision: number): Promise<{ trip: TripDetails }>
  getTrip(id: string): Promise<{ trip: TripDetails }>
  getTripEvents(id: string, afterId: number): Promise<{ events: TripEvent[]; latestRevision?: number }>
}

export interface TripSyncCallbacks {
  onTripChange: (trip: TripDetails) => void
  onRemoteDays: (days: DayPlan[]) => void
  onPlansChange: (plans: PlanOption[]) => void
  notify: (title: string, detail?: string) => void
  onCollaborationChange?: () => void
}

export interface TripSyncSnapshot {
  tripId: string | null
  revision: number | null
  saveState: TripSaveState
  isSyncing: boolean
  isSaving: boolean
  isPolling: boolean
  hasPendingChanges: boolean
  lastEventId: string
  pollError: string | null
}

export interface TripSyncCoordinatorOptions extends TripSyncCallbacks {
  api?: TripSyncApi
  debounceMs?: number
  pollIntervalMs?: number
  pollingEnabled?: boolean
}

export interface UseTripSyncOptions extends TripSyncCallbacks {
  activeTrip: TripDetails | null
  api?: TripSyncApi
  debounceMs?: number
  pollIntervalMs?: number
  pollingEnabled?: boolean
}

const defaultApi: TripSyncApi = {
  updateTripDays: (id, days, expectedRevision) => apiClient.updateTripDays(id, days, expectedRevision),
  getTrip: (id) => apiClient.getTrip(id),
  getTripEvents: (id, afterId) => apiClient.getTripEvents(id, afterId),
}

const initialSnapshot: TripSyncSnapshot = {
  tripId: null,
  revision: null,
  saveState: 'local',
  isSyncing: false,
  isSaving: false,
  isPolling: false,
  hasPendingChanges: false,
  lastEventId: '0',
  pollError: null,
}

function isRevisionConflict(error: unknown) {
  return error instanceof ApiError && (error.status === 409 || error.code === 'REVISION_CONFLICT')
}

function eventIdNumber(id: string) {
  const value = Number(id)
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function isStoppedSaveState(state: TripSaveState) {
  return state === 'error' || state === 'conflict'
}

/**
 * Framework-independent save/poll coordinator. All asynchronous operations are
 * scoped by a generation token, so a late response can never enter a newer trip.
 */
export class TripSyncCoordinator {
  private readonly api: TripSyncApi
  private readonly callbacks: TripSyncCallbacks
  private readonly debounceMs: number
  private readonly pollIntervalMs: number
  private readonly pollingEnabled: boolean
  private readonly listeners = new Set<() => void>()

  private trip: TripDetails | null = null
  private snapshot = initialSnapshot
  private saveState: TripSaveState = 'local'
  private pendingDays: DayPlan[] | null = null
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  private savePromise: Promise<void> | null = null
  private remoteFetchPromise: Promise<void> | null = null
  private pollInFlight = false
  private pollError: string | null = null
  private pollErrorNotified = false
  private lastEventId = 0
  private remoteRevisionWaiting: number | null = null
  private generation = 0
  private destroyed = false

  constructor(options: TripSyncCoordinatorOptions) {
    this.api = options.api ?? defaultApi
    this.callbacks = options
    this.debounceMs = options.debounceMs ?? 650
    this.pollIntervalMs = options.pollIntervalMs ?? 5000
    this.pollingEnabled = options.pollingEnabled ?? true
  }

  getSnapshot = (): TripSyncSnapshot => this.snapshot

  // React StrictMode replays effects in development. The hook calls activate
  // before applying its trip on each setup; a real unmount never calls it again.
  activate = () => {
    if (!this.destroyed) return
    this.destroyed = false
    this.generation += 1
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit() {
    this.snapshot = {
      tripId: this.trip?.id ?? null,
      revision: this.trip?.revision ?? null,
      saveState: this.saveState,
      isSyncing: this.savePromise !== null || this.remoteFetchPromise !== null,
      isSaving: this.savePromise !== null,
      isPolling: this.pollInFlight,
      hasPendingChanges: this.pendingDays !== null,
      lastEventId: String(this.lastEventId),
      pollError: this.pollError,
    }
    this.listeners.forEach((listener) => listener())
  }

  private clearSaveTimer() {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
  }

  private clearPollTimer() {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer)
      this.pollTimer = null
    }
  }

  setActiveTrip = (nextTrip: TripDetails | null) => {
    if (this.destroyed || nextTrip === this.trip) return
    const previousId = this.trip?.id ?? null
    const nextId = nextTrip?.id ?? null

    if (previousId !== nextId) {
      this.generation += 1
      this.clearSaveTimer()
      this.clearPollTimer()
      this.trip = nextTrip
      this.pendingDays = null
      this.savePromise = null
      this.remoteFetchPromise = null
      this.pollInFlight = false
      this.lastEventId = 0
      this.remoteRevisionWaiting = null
      this.pollError = null
      this.pollErrorNotified = false
      this.saveState = nextTrip ? 'saved' : 'local'
      this.emit()
      this.schedulePoll()
      return
    }

    if (!nextTrip || !this.trip) return
    nextTrip = { ...nextTrip, role: nextTrip.role ?? this.trip.role }
    if (nextTrip.revision < this.trip.revision) return
    if (nextTrip.revision === this.trip.revision) {
      this.trip = nextTrip
      this.emit()
      return
    }

    // A newer trip supplied by the parent is accepted only while there is no
    // local edit to protect. Otherwise it is treated as a visible conflict.
    if (this.pendingDays !== null || this.savePromise !== null) {
      this.remoteRevisionWaiting = nextTrip.revision
      this.saveState = 'conflict'
      this.callbacks.notify('检测到云端新版本', '你的未保存修改仍保留在当前页面，没有被覆盖。')
    } else {
      this.trip = nextTrip
      this.saveState = 'saved'
      this.remoteRevisionWaiting = null
    }
    this.emit()
  }

  queueDaysSave = (days: DayPlan[]) => {
    if (this.destroyed) return
    if (!this.trip) {
      this.pendingDays = null
      this.saveState = 'local'
      this.emit()
      return
    }

    this.pendingDays = days
    if (this.saveState !== 'conflict') this.saveState = 'saving'
    this.emit()

    // A conflict requires an explicit reload decision. Other errors can be
    // retried by another edit or by calling retry().
    if (this.saveState === 'conflict' || this.savePromise !== null) return
    this.clearSaveTimer()
    const generation = this.generation
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      if (generation === this.generation) void this.startSave()
    }, this.debounceMs)
  }

  private async startSave(): Promise<void> {
    if (this.savePromise) return this.savePromise
    if (!this.trip || !this.pendingDays || this.saveState === 'conflict' || this.destroyed) return

    const tripId = this.trip.id
    const expectedRevision = this.trip.revision
    const days = this.pendingDays
    this.pendingDays = null
    const generation = this.generation

    const operation = this.performSave(tripId, days, expectedRevision, generation)
    this.savePromise = operation
    this.saveState = 'saving'
    this.emit()

    try {
      await operation
    } finally {
      if (this.savePromise === operation) this.savePromise = null
      if (generation === this.generation && !this.destroyed) {
        if (this.pendingDays && this.saveState === 'saving') {
          void this.startSave()
        } else {
          this.emit()
        }
      }
    }
  }

  private async performSave(tripId: string, days: DayPlan[], expectedRevision: number, generation: number) {
    this.saveState = 'saving'
    this.emit()
    try {
      const result = await this.api.updateTripDays(tripId, toApiDays(days), expectedRevision)
      if (this.destroyed || generation !== this.generation || this.trip?.id !== tripId) return

      const nextTrip = { ...result.trip, role: result.trip.role ?? this.trip.role }
      this.trip = nextTrip
      this.callbacks.onTripChange(nextTrip)
      if (this.remoteRevisionWaiting !== null && this.remoteRevisionWaiting <= result.trip.revision) {
        this.remoteRevisionWaiting = null
      }
      if (this.remoteRevisionWaiting !== null && this.remoteRevisionWaiting > result.trip.revision) {
        this.saveState = 'conflict'
        this.callbacks.notify('云端已有更新版本', '你的修改没有被用于覆盖其他成员的内容，请检查版本冲突。')
      } else {
        this.saveState = this.pendingDays ? 'saving' : 'saved'
      }
      this.emit()
    } catch (error) {
      if (this.destroyed || generation !== this.generation || this.trip?.id !== tripId) return
      // Preserve the newest edit. If no newer edit exists, restore the exact
      // full snapshot that failed so retry/reload never loses user work.
      if (this.pendingDays === null) this.pendingDays = days
      this.saveState = isRevisionConflict(error) ? 'conflict' : 'error'
      this.emit()
      if (isRevisionConflict(error)) {
        this.callbacks.notify('行程存在版本冲突', '已保留你的修改，未自动覆盖云端版本。')
      } else {
        this.callbacks.notify('云端保存失败', '修改仍保留在当前页面，可重试保存。')
      }
    }
  }

  flush = async (): Promise<boolean> => {
    this.clearSaveTimer()
    // Each operation resolves after handling success/failure. New edits made
    // while awaiting are included until the queue is idle or needs a decision.
    while (this.pendingDays || this.savePromise) {
      if (this.destroyed || isStoppedSaveState(this.saveState)) return false
      await this.startSave()
      if (isStoppedSaveState(this.saveState)) return false
    }
    return !this.destroyed && !isStoppedSaveState(this.saveState) && this.pendingDays === null && this.savePromise === null
  }

  retry = async (): Promise<void> => {
    if (this.destroyed || !this.trip || !this.pendingDays || this.saveState === 'conflict') return
    this.saveState = 'saving'
    this.emit()
    await this.startSave()
  }

  reload = async (): Promise<void> => {
    if (this.destroyed || !this.trip) return
    const tripId = this.trip.id
    this.generation += 1
    const generation = this.generation
    this.clearSaveTimer()
    this.clearPollTimer()
    this.pendingDays = null
    this.savePromise = null
    this.remoteFetchPromise = null
    this.pollInFlight = false
    this.remoteRevisionWaiting = null
    this.lastEventId = 0
    this.saveState = 'saving'
    this.emit()
    await this.fetchAndApplyRemote(tripId, generation, true)
    if (generation === this.generation && !this.destroyed) this.schedulePoll()
  }

  private async fetchAndApplyRemote(tripId: string, generation: number, explicitReload: boolean) {
    if (this.remoteFetchPromise) return this.remoteFetchPromise
    const operation = (async () => {
      try {
        const result = await this.api.getTrip(tripId)
        if (this.destroyed || generation !== this.generation || this.trip?.id !== tripId) return
        const nextTrip = { ...result.trip, role: result.trip.role ?? this.trip.role }
        this.trip = nextTrip
        this.callbacks.onTripChange(nextTrip)
        this.callbacks.onRemoteDays(toUiDays(result.trip.days, result.trip.brief.destination))
        this.callbacks.onPlansChange(toUiPlans(result.trip.plans))
        this.remoteRevisionWaiting = null
        this.pollError = null
        this.pollErrorNotified = false
        this.saveState = 'saved'
        this.emit()
        if (explicitReload) this.callbacks.notify('已加载云端最新行程', '本地未保存修改已按你的确认放弃。')
      } catch (error) {
        if (this.destroyed || generation !== this.generation || this.trip?.id !== tripId) return
        if (explicitReload) {
          this.saveState = 'error'
          this.emit()
          this.callbacks.notify('重新加载失败', error instanceof ApiError ? error.message : '请稍后重试。')
        } else {
          this.setPollError(error)
        }
      }
    })()
    this.remoteFetchPromise = operation
    this.emit()
    try {
      await operation
    } finally {
      if (this.remoteFetchPromise === operation) this.remoteFetchPromise = null
      if (generation === this.generation && !this.destroyed) this.emit()
    }
  }

  private schedulePoll() {
    this.clearPollTimer()
    if (!this.pollingEnabled || !this.trip || this.destroyed) return
    const generation = this.generation
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null
      if (generation === this.generation) void this.pollNow().finally(() => {
        if (generation === this.generation && !this.destroyed) this.schedulePoll()
      })
    }, this.pollIntervalMs)
  }

  private setPollError(error: unknown) {
    this.pollError = error instanceof ApiError ? error.message : '协作同步暂时不可用'
    if (!this.pollErrorNotified) {
      this.pollErrorNotified = true
      this.callbacks.notify('协作同步暂时中断', '本地编辑与保存不受影响，系统会继续尝试同步。')
    }
    this.emit()
  }

  pollNow = async (): Promise<void> => {
    if (this.destroyed || !this.trip || this.pollInFlight) return
    const tripId = this.trip.id
    const generation = this.generation
    this.pollInFlight = true
    this.emit()
    try {
      const result = await this.api.getTripEvents(tripId, this.lastEventId)
      if (this.destroyed || generation !== this.generation || this.trip?.id !== tripId) return
      this.pollError = null
      this.pollErrorNotified = false
      const highestEventId = result.events.reduce((highest, event) => Math.max(highest, eventIdNumber(event.id)), this.lastEventId)
      this.lastEventId = highestEventId
      if (result.events.some((event) => event.type.startsWith('member.') || event.type.startsWith('vote.'))) {
        this.callbacks.onCollaborationChange?.()
      }
      const eventRevision = result.events.reduce((highest, event) => Math.max(highest, event.revision), 0)
      const remoteRevision = result.latestRevision ?? eventRevision
      const localRevision = this.trip.revision

      if (remoteRevision <= localRevision) {
        this.emit()
        return
      }

      this.remoteRevisionWaiting = remoteRevision
      if (this.pendingDays !== null || this.savePromise !== null) {
        // Do not overwrite dirty state. During a save, wait for its result so
        // our own newly-created event is not mistaken for another member's edit.
        if (this.savePromise === null) {
          this.saveState = 'conflict'
          this.callbacks.notify('检测到云端新版本', '你的未保存修改未被覆盖，请检查版本冲突。')
        }
        this.emit()
        return
      }

      await this.fetchAndApplyRemote(tripId, generation, false)
    } catch (error) {
      if (this.destroyed || generation !== this.generation || this.trip?.id !== tripId) return
      this.setPollError(error)
    } finally {
      if (generation === this.generation && !this.destroyed) {
        this.pollInFlight = false
        this.emit()
      }
    }
  }

  destroy = () => {
    if (this.destroyed) return
    this.destroyed = true
    this.generation += 1
    this.clearSaveTimer()
    this.clearPollTimer()
    this.pendingDays = null
    this.savePromise = null
    this.remoteFetchPromise = null
    this.trip = null
    this.pollInFlight = false
    this.saveState = 'local'
    this.emit()
    this.listeners.clear()
  }
}

export function useTripSync(options: UseTripSyncOptions) {
  const callbacksRef = useRef<TripSyncCallbacks>(options)
  callbacksRef.current = options
  const coordinatorRef = useRef<TripSyncCoordinator | null>(null)

  if (coordinatorRef.current === null) {
    coordinatorRef.current = new TripSyncCoordinator({
      api: options.api,
      debounceMs: options.debounceMs,
      pollIntervalMs: options.pollIntervalMs,
      pollingEnabled: options.pollingEnabled,
      onTripChange: (trip) => callbacksRef.current.onTripChange(trip),
      onRemoteDays: (days) => callbacksRef.current.onRemoteDays(days),
      onPlansChange: (plans) => callbacksRef.current.onPlansChange(plans),
      notify: (title, detail) => callbacksRef.current.notify(title, detail),
      onCollaborationChange: () => callbacksRef.current.onCollaborationChange?.(),
    })
  }
  const coordinator = coordinatorRef.current

  useEffect(() => {
    coordinator.activate()
    coordinator.setActiveTrip(options.activeTrip)
  }, [coordinator, options.activeTrip])

  useEffect(() => () => coordinator.destroy(), [coordinator])

  const snapshot = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot, coordinator.getSnapshot)

  return {
    ...snapshot,
    queueDaysSave: coordinator.queueDaysSave,
    reload: coordinator.reload,
    retry: coordinator.retry,
    flush: coordinator.flush,
    pollNow: coordinator.pollNow,
  }
}
