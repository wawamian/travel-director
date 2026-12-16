CREATE TABLE password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_token_hash_length CHECK (length(token_hash) = 64)
);

CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens(user_id, created_at DESC);
CREATE INDEX password_reset_tokens_expiry_idx ON password_reset_tokens(expires_at) WHERE used_at IS NULL;

CREATE TABLE trip_progress (
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id, activity_id)
);

CREATE INDEX trip_progress_user_idx ON trip_progress(user_id, trip_id);
