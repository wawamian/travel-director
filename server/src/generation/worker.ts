import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { ZodError } from 'zod'
import type { AppConfig } from '../config.js'
import { withTransaction } from '../db/pool.js'
import { AppError } from '../lib/errors.js'
import { can, type MemberRole } from '../lib/permissions.js'
import { assertRevision, bumpRevisionAndEvent } from '../lib/revision.js'
import { briefSchema } from '../lib/schemas.js'
import { getPoiProvider, getTravelModelProvider, getWalkingRouteProvider } from '../providers/index.js'
import { schedulePlansWithRoutes } from './routing.js'
import { validateGeneratedPlans } from '../providers/generation.js'
import type { PoiProvider, TravelModelProvider, WalkingRouteProvider } from '../providers/types.js'
import type { GenerationJobRow } from './job.js'

interface GenerationWorkerOptions {
  pool: Pool
  config: AppConfig
  poiProvider?: PoiProvider
  modelProvider?: TravelModelProvider
  routeProvider?: WalkingRouteProvider
  allowUnverifiedRoutes?: boolean
  workerId?: string
}

type GeneratedPlans = ReturnType<typeof validateGeneratedPlans>['plans']

export class GenerationWorker {
  private readonly pool: Pool
  private readonly config: AppConfig
  private readonly poiProvider: PoiProvider | undefined
  private readonly modelProvider: TravelModelProvider | undefined
  private readonly routeProvider: WalkingRouteProvider | undefined
  private readonly allowUnverifiedRoutes: boolean
  private readonly workerId: string
  private readonly active = new Set<Promise<void>>()
  private timer: NodeJS.Timeout | undefined
  private ticking = false
  private stopping = false

  constructor(options: GenerationWorkerOptions) {
    this.pool = options.pool
    this.config = options.config
    this.poiProvider = options.poiProvider
    this.modelProvider = options.modelProvider
    if (options.allowUnverifiedRoutes && options.config.NODE_ENV === 'production') {
      throw new Error('Unverified route bypass is forbidden in production')
    }
    this.routeProvider = options.routeProvider
    this.allowUnverifiedRoutes = options.allowUnverifiedRoutes ?? false
    this.workerId = options.workerId ?? `worker-${randomUUID()}`
  }

  start() {
    if (this.timer) return
    this.stopping = false
    void this.tick()
    this.timer = setInterval(() => { void this.tick() }, this.config.GENERATION_WORKER_POLL_MS)
  }

  async stop() {
    this.stopping = true
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    await Promise.allSettled([...this.active])
  }

  async claimNextJob() {
    return withTransaction(this.pool, async (client) => {
      const result = await client.query<GenerationJobRow>(
        `WITH candidate AS (
           SELECT id FROM generation_jobs
           WHERE status = 'queued'
              OR (status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < now() - ($1::double precision * interval '1 millisecond')))
           ORDER BY created_at
           FOR UPDATE SKIP LOCKED
           LIMIT 1
         )
         UPDATE generation_jobs AS j
         SET status = 'running', attempt_count = j.attempt_count + 1,
             locked_by = $2, lease_id = gen_random_uuid(),
             started_at = COALESCE(j.started_at, now()), completed_at = NULL,
             heartbeat_at = now(), updated_at = now(), error_code = NULL,
             plan_ids = '[]'::jsonb, result_revision = NULL, candidate_count = NULL
         FROM candidate WHERE j.id = candidate.id
         RETURNING j.*`,
        [this.config.GENERATION_JOB_STALE_MS, this.workerId],
      )
      return result.rows[0] ?? null
    })
  }

  async runOne() {
    const job = await this.claimNextJob()
    if (!job) return false
    await this.processClaimed(job)
    return true
  }

  private async tick() {
    if (this.ticking || this.stopping) return
    this.ticking = true
    try {
      while (!this.stopping && this.active.size < this.config.GENERATION_WORKER_CONCURRENCY) {
        const job = await this.claimNextJob()
        if (!job) break
        let task: Promise<void>
        task = this.processClaimed(job).finally(() => { this.active.delete(task) })
        this.active.add(task)
      }
    } catch {
      // Database failures are retried on the next poll without exposing job contents.
    } finally {
      this.ticking = false
    }
  }

  private async processClaimed(job: GenerationJobRow) {
    const heartbeat = setInterval(() => {
      void this.pool.query(
        `UPDATE generation_jobs SET heartbeat_at = now(), updated_at = now()
         WHERE id = $1 AND lease_id = $2 AND status = 'running'`,
        [job.id, job.lease_id],
      ).catch(() => undefined)
    }, this.config.GENERATION_HEARTBEAT_MS)
    heartbeat.unref()
    try {
      await this.executeJob(job)
    } catch (error) {
      await this.markFailed(job, publicGenerationError(error))
    } finally {
      clearInterval(heartbeat)
    }
  }

  private async executeJob(job: GenerationJobRow) {
    const state = await this.pool.query<{
      revision: number
      brief: Record<string, unknown>
      role: MemberRole | null
    }>(
      `SELECT t.revision, t.brief, m.role FROM trips t
       LEFT JOIN trip_members m ON m.trip_id = t.id AND m.user_id = $2
       WHERE t.id = $1`,
      [job.trip_id, job.user_id],
    )
    const current = state.rows[0]
    if (!current) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip no longer exists')
    assertWorkerPermission(current.role)
    assertRevision(job.expected_revision, current.revision)
    const brief = briefSchema.parse(current.brief)
    const mapProvider = this.poiProvider ?? getPoiProvider(this.config)
    const modelProvider = this.modelProvider ?? getTravelModelProvider(this.config)
    const candidates = await mapProvider.searchPois({ destination: job.destination, keywords: job.keywords, limit: 25 })
    if (candidates.length === 0) throw new AppError(422, 'NO_REAL_POIS', 'No verified POI candidates were returned')
    const raw = await modelProvider.generateTravelPlan({ destination: job.destination, brief, candidates })
    const { plans } = validateGeneratedPlans(raw, candidates)
    const routedPlans = await schedulePlansWithRoutes(plans, {
      provider: this.routeProvider ?? (this.allowUnverifiedRoutes ? undefined : getWalkingRouteProvider(this.config)),
      allowUnverified: this.allowUnverifiedRoutes,
      concurrency: this.config.GENERATION_ROUTE_CONCURRENCY,
    })
    await this.completeSuccess(job, routedPlans, candidates.length)
  }

  private async completeSuccess(job: GenerationJobRow, plans: GeneratedPlans, candidateCount: number) {
    await withTransaction(this.pool, async (client) => {
      await this.assertLease(client, job)
      const tripResult = await client.query<{ revision: number }>(
        'SELECT revision FROM trips WHERE id = $1 FOR UPDATE',
        [job.trip_id],
      )
      const trip = tripResult.rows[0]
      if (!trip) throw new AppError(404, 'TRIP_NOT_FOUND', 'Trip no longer exists')
      const membership = await client.query<{ role: MemberRole | null }>(
        'SELECT role FROM trip_members WHERE trip_id = $1 AND user_id = $2',
        [job.trip_id, job.user_id],
      )
      assertWorkerPermission(membership.rows[0]?.role ?? null)
      assertRevision(job.expected_revision, trip.revision)
      const updated = await client.query(
        `UPDATE trips SET plans = $3::jsonb, selected_plan_id = NULL, status = 'draft'
         WHERE id = $1 AND revision = $2`,
        [job.trip_id, job.expected_revision, JSON.stringify(plans)],
      )
      if (updated.rowCount !== 1) throw new AppError(409, 'REVISION_CONFLICT', 'Trip was modified during generation')
      const revision = await bumpRevisionAndEvent(client, {
        tripId: job.trip_id,
        expectedRevision: job.expected_revision,
        actorId: job.user_id,
        type: 'plans.generated',
        payload: { candidateCount, planIds: plans.map((plan) => plan.id), jobId: job.id },
      })
      const completed = await client.query(
        `UPDATE generation_jobs SET status = 'succeeded', plan_ids = $3::jsonb,
             result_revision = $4, candidate_count = $5, error_code = NULL,
             completed_at = now(), heartbeat_at = now(), updated_at = now()
         WHERE id = $1 AND lease_id = $2 AND status = 'running'`,
        [job.id, job.lease_id, JSON.stringify(plans.map((plan) => plan.id)), revision, candidateCount],
      )
      if (completed.rowCount !== 1) throw new AppError(409, 'GENERATION_JOB_LEASE_LOST', 'Generation job lease was lost')
    })
  }

  private async assertLease(client: PoolClient, job: GenerationJobRow) {
    const result = await client.query(
      `SELECT 1 FROM generation_jobs WHERE id = $1 AND lease_id = $2 AND status = 'running'`,
      [job.id, job.lease_id],
    )
    if (result.rowCount !== 1) throw new AppError(409, 'GENERATION_JOB_LEASE_LOST', 'Generation job lease was lost')
  }

  private async markFailed(job: GenerationJobRow, errorCode: string) {
    await this.pool.query(
      `UPDATE generation_jobs SET status = 'failed', error_code = $3,
           completed_at = now(), heartbeat_at = now(), updated_at = now()
       WHERE id = $1 AND lease_id = $2 AND status = 'running'`,
      [job.id, job.lease_id, errorCode],
    ).catch(() => undefined)
  }
}

function assertWorkerPermission(role: MemberRole | null) {
  if (!role || !can(role, 'update')) throw new AppError(403, 'FORBIDDEN', 'Generation permission was revoked')
}

function publicGenerationError(error: unknown) {
  if (error instanceof AppError) return error.code
  if (error instanceof ZodError) return 'VALIDATION_ERROR'
  return 'GENERATION_FAILED'
}
