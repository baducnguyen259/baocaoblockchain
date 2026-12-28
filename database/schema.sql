CREATE TABLE IF NOT EXISTS office_staff (
  username text PRIMARY KEY,
  password_hash text NOT NULL,
  wallet text
);
ALTER TABLE office_staff ALTER COLUMN wallet DROP NOT NULL;
ALTER TABLE office_staff ADD COLUMN IF NOT EXISTS faculty text;
CREATE TABLE IF NOT EXISTS office_sessions (
  token_hash text PRIMARY KEY,
  username text NOT NULL REFERENCES office_staff ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS office_transcripts (
  registry_id text NOT NULL,
  fingerprint text NOT NULL,
  wallet text NOT NULL,
  created_by text NOT NULL REFERENCES office_staff,
  file jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  PRIMARY KEY (registry_id, fingerprint, wallet)
);
CREATE INDEX IF NOT EXISTS office_transcripts_wallet_idx
  ON office_transcripts (registry_id, wallet, created_at DESC);
