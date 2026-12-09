-- 026: login attempt throttling table
--
-- Run in the Supabase SQL editor BEFORE deploying the security release.
-- Additive and safe to run more than once. Nothing existing uses it.
-- Rollback: drop table if exists auth_failed_attempts;
--
-- lib/server/rate-limit.ts records one row per failed login (and per
-- public payment prompt / school registration) keyed by what was attempted
-- and from where, e.g. "pin:<school>:<ip>". Too many rows for a key in the
-- last 15 minutes = that key is locked out for a while. If this table is
-- missing the app still works, just without brute-force protection.
-- Only the server (service role) touches it.

CREATE TABLE IF NOT EXISTS auth_failed_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_key text NOT NULL CHECK (char_length(attempt_key) <= 300),
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_failed_attempts_key_time
  ON auth_failed_attempts (attempt_key, attempted_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_failed_attempts_time
  ON auth_failed_attempts (attempted_at);

-- Server only: RLS on with no policies, and no grants for browser roles.
ALTER TABLE auth_failed_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_failed_attempts FROM anon, authenticated;

-- Old rows are useless after the 15-minute window. Optional housekeeping,
-- run now and then (or schedule with pg_cron if it is enabled):
--   delete from auth_failed_attempts where attempted_at < now() - interval '1 day';

-- Check (expect: 1 row, rls = true):
--   select relname, relrowsecurity as rls from pg_class where relname = 'auth_failed_attempts';
