ALTER TABLE users ADD COLUMN email_verified_at timestamptz;

CREATE TABLE email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_verification_token_hash_length CHECK (length(token_hash) = 64)
);

CREATE INDEX email_verification_tokens_user_idx ON email_verification_tokens(user_id, created_at DESC);
CREATE INDEX email_verification_tokens_expiry_idx ON email_verification_tokens(expires_at) WHERE used_at IS NULL;
