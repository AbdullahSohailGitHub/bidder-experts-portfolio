-- Social Scheduler (Dec 2026). SQLite / libSQL (Turso). Times are Unix milliseconds (UTC).
-- Applied automatically the first time the scheduler's server code runs, and by
-- `node scripts/social-migrate.mjs`. Every statement is safe to run twice.

CREATE TABLE IF NOT EXISTS social_accounts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,              -- linkedin_org | linkedin_person | facebook_page | instagram | test
  external_id TEXT NOT NULL,           -- LinkedIn org id / member sub, Facebook page id, Instagram user id
  name TEXT NOT NULL,
  username TEXT,
  token_enc TEXT,                      -- AES-256-GCM, key SOCIAL_ENCRYPTION_KEY
  refresh_enc TEXT,
  token_expires_at INTEGER,
  refresh_expires_at INTEGER,
  needs_reconnect INTEGER NOT NULL DEFAULT 0,
  meta TEXT,
  connected_at INTEGER NOT NULL,
  is_test INTEGER NOT NULL DEFAULT 0,
  UNIQUE(platform, external_id)
);

CREATE TABLE IF NOT EXISTS social_oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  kind TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,                  -- video | image | document | text
  doc_title TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_media (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  role TEXT NOT NULL,                  -- main | thumbnail | slide
  sort INTEGER NOT NULL DEFAULT 0,
  storage_key TEXT NOT NULL,
  url TEXT NOT NULL,                   -- public https address (Vercel Blob)
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- One row per platform of a post. This is what gets approved and published.
CREATE TABLE IF NOT EXISTS social_targets (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  account_id TEXT,
  caption_override TEXT,
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | approved | publishing | published | failed | needs_check
  attempts INTEGER NOT NULL DEFAULT 0,  -- automatic retries used (max 3)
  next_attempt_at INTEGER,
  locked_at INTEGER,
  lock_token TEXT,
  stage TEXT,                           -- JSON progress (uploads, containers) so a run can resume
  last_error TEXT,
  remote_id TEXT,
  remote_url TEXT,
  approved_at INTEGER,
  approved_by TEXT,
  published_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  level TEXT NOT NULL,                  -- info | warn | error
  action TEXT,                          -- attempt | retry | published | needs_check | failed | edit | approve | connect | ...
  post_id TEXT,
  target_id TEXT,
  platform TEXT,
  attempt INTEGER,
  http_status INTEGER,
  actor TEXT,
  message TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS social_targets_due ON social_targets(status, scheduled_at);
CREATE INDEX IF NOT EXISTS social_targets_post ON social_targets(post_id);
CREATE INDEX IF NOT EXISTS social_media_post ON social_media(post_id);
CREATE INDEX IF NOT EXISTS social_activity_at ON social_activity(at);
