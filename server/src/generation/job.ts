export interface GenerationJobRow {
  id: string
  trip_id: string
  user_id: string
  idempotency_key: string
  expected_revision: number
  destination: string
  keywords: string[]
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  error_code: string | null
  plan_ids: string[]
  result_revision: number | null
  candidate_count: number | null
  attempt_count: number
  locked_by: string | null
  lease_id: string | null
  created_at: Date
  updated_at: Date
  started_at: Date | null
  completed_at: Date | null
  heartbeat_at: Date | null
}

export function serializeGenerationJob(job: GenerationJobRow) {
  return {
    id: job.id,
    tripId: job.trip_id,
    idempotencyKey: job.idempotency_key,
    status: job.status,
    expectedRevision: job.expected_revision,
    planIds: job.plan_ids,
    revision: job.result_revision,
    candidateCount: job.candidate_count,
    error: job.error_code ? { code: job.error_code } : null,
    attemptCount: job.attempt_count,
    createdAt: job.created_at,
    updatedAt: job.updated_at,
    startedAt: job.started_at,
    completedAt: job.completed_at,
    heartbeatAt: job.heartbeat_at,
  }
}
