CREATE TABLE IF NOT EXISTS office_staff (
  username text PRIMARY KEY,
  password_hash text NOT NULL,
  wallet text
);
ALTER TABLE office_staff ALTER COLUMN wallet DROP NOT NULL;
ALTER TABLE office_staff ADD COLUMN IF NOT EXISTS faculty text;
ALTER TABLE office_staff ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE office_staff ADD COLUMN IF NOT EXISTS position_title text;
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

-- Dữ liệu học vụ được tách theo sổ, kể cả khi hai sổ dùng cùng mã sinh viên.
CREATE TABLE IF NOT EXISTS campus_profiles (
  registry_id text NOT NULL,
  id text NOT NULL,
  issuer text,
  data jsonb NOT NULL,
  username text,
  password_hash text,
  row_id bigint GENERATED ALWAYS AS IDENTITY,
  PRIMARY KEY (registry_id, id),
  UNIQUE (registry_id, username)
);
CREATE INDEX IF NOT EXISTS campus_student ON campus_profiles
  (registry_id, (data->>'institution'), (data->>'studentId'));
CREATE TABLE IF NOT EXISTS campus_edits (
  registry_id text NOT NULL,
  fp text NOT NULL,
  previous text NOT NULL,
  reason text,
  operator text,
  row_id bigint GENERATED ALWAYS AS IDENTITY,
  PRIMARY KEY (registry_id, fp)
);
CREATE TABLE IF NOT EXISTS campus_pdf (
  registry_id text NOT NULL,
  digest text NOT NULL,
  fingerprint text NOT NULL,
  PRIMARY KEY (registry_id, digest)
);
CREATE TABLE IF NOT EXISTS campus_imports (
  registry_id text PRIMARY KEY,
  imported_at timestamptz NOT NULL DEFAULT now()
);

-- confirmed_at vẫn là nguồn xác định hồ sơ đã đối soát của các phiên bản trước.
ALTER TABLE office_transcripts ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'waiting';
ALTER TABLE office_transcripts ADD COLUMN IF NOT EXISTS tx_hash text;
ALTER TABLE office_transcripts ADD COLUMN IF NOT EXISTS checked_at timestamptz;
ALTER TABLE office_transcripts ADD COLUMN IF NOT EXISTS audit jsonb NOT NULL DEFAULT '[]'::jsonb;
UPDATE office_transcripts SET state='confirmed' WHERE confirmed_at IS NOT NULL AND state<>'confirmed';
CREATE INDEX IF NOT EXISTS office_transcripts_student
  ON office_transcripts(registry_id, (file->'transcript'->>'studentId'));

-- Liên kết bản chờ với bản gốc để tiếp tục đính chính sau khi tải lại trang.
ALTER TABLE office_transcripts ADD COLUMN IF NOT EXISTS previous_fp text;
ALTER TABLE office_transcripts ADD COLUMN IF NOT EXISTS revoke_hash text;
UPDATE office_transcripts t SET previous_fp=e.previous FROM campus_edits e
  WHERE e.registry_id=t.registry_id AND e.fp=t.fingerprint AND t.previous_fp IS NULL;

-- Lưu bản mã theo sổ. Không lưu mã đọc hoặc khóa quản lý dạng rõ.
CREATE TABLE IF NOT EXISTS transcript_shares (
  registry_id text NOT NULL,
  code_hash text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (registry_id, code_hash)
);
