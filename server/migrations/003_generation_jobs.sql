CREATE TABLE generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  expected_revision integer NOT NULL CHECK (expected_revision > 0),
  destination text NOT NULL CHECK (char_length(destination) BETWEEN 1 AND 120),
  keywords jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(keywords) = 'array'),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  error_code text,
  plan_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(plan_ids) = 'array'),
  result_revision integer CHECK (result_revision > 0),
  candidate_count integer CHECK (candidate_count >= 0),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  locked_by text,
  lease_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  heartbeat_at timestamptz,
  UNIQUE (trip_id, idempotency_key)
);

CREATE INDEX generation_jobs_claim_idx ON generation_jobs(status, heartbeat_at, created_at);
CREATE INDEX generation_jobs_user_quota_idx ON generation_jobs(user_id, created_at DESC);
CREATE INDEX generation_jobs_trip_quota_idx ON generation_jobs(trip_id, created_at DESC);
