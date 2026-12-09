-- 027: SECURITY - close every direct browser write to the database
--
-- RUN THIS ONLY AFTER the security release (server-side writes) is deployed
-- and confirmed live. Running it first breaks every page that still writes
-- from the browser (marks entry, learners, admin portal) until the deploy.
-- Safe to run more than once.
-- Emergency undo: scripts/027_rollback_lock_browser_writes.sql (re-opens the hole).
--
-- What it does, for every table in the public schema except the requisition
-- module (profiles, requisitions, requisition_items: those use Supabase Auth
-- logins and have their own row rules):
--   1. Removes every INSERT / UPDATE / DELETE policy for browser roles.
--      An "ALL" policy is replaced by a SELECT policy with the same rule,
--      so reads that worked keep working.
--   2. Turns row level security ON. A table that had it OFF (fully open)
--      gets one "anyone may read" policy, so its reads are unchanged.
--   3. Revokes INSERT, UPDATE, DELETE, TRUNCATE from anon and authenticated.
--   4. Server-only tables (activity_logs, login attempts, credentials,
--      payments, national exam results) also lose browser SELECT.
-- Views (classes_public, teacher_accounts_public, ...) lose write grants:
-- a simple view is writable and runs as its owner, which skips row rules,
-- so a writable view was a way around every lock on the table under it.
-- The "resources" storage bucket loses its public upload/delete policies
-- (uploads now use one-time signed URLs issued to the super admin).
-- Finally, teacher PINs are removed from the activity log.
--
-- The app's server (service_role) bypasses all of this and is unaffected.
-- Before running, confirm SUPABASE_SERVICE_ROLE_KEY is set in Vercel:
-- without it the server falls back to the public key and every save fails.

DO $$
DECLARE
  excluded    text[] := ARRAY['profiles', 'requisitions', 'requisition_items'];
  server_only text[] := ARRAY['activity_logs', 'auth_failed_attempts', 'school_credentials',
                              'payment_transactions', 'national_exam_candidates', 'national_exam_results'];
  t record;
  p record;
  role_list text;
  read_name text;
BEGIN
  FOR t IN
    SELECT c.relname, c.relrowsecurity AS rls_on
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT (c.relname = ANY (excluded))
    ORDER BY c.relname
  LOOP
    FOR p IN
      SELECT policyname, cmd, qual, roles
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t.relname
    LOOP
      IF p.cmd IN ('INSERT', 'UPDATE', 'DELETE') THEN
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t.relname);
        RAISE NOTICE '%: dropped write policy "%"', t.relname, p.policyname;

      ELSIF p.cmd = 'ALL' THEN
        IF t.rls_on AND NOT (t.relname = ANY (server_only)) THEN
          SELECT string_agg(CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END, ', ')
            INTO role_list FROM unnest(p.roles) AS r;
          read_name := left(p.policyname, 55) || '_read';
          IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t.relname AND policyname = read_name) THEN
            EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO %s USING (%s)',
                           read_name, t.relname, role_list, coalesce(p.qual, 'true'));
          END IF;
        END IF;
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t.relname);
        RAISE NOTICE '%: replaced ALL policy "%" with read-only', t.relname, p.policyname;

      ELSIF p.cmd = 'SELECT' AND t.relname = ANY (server_only) THEN
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t.relname);
        RAISE NOTICE '%: dropped browser read policy "%" (server only)', t.relname, p.policyname;
      END IF;
    END LOOP;

    -- A table that was fully open keeps its reads open (writes close below).
    IF NOT t.rls_on AND NOT (t.relname = ANY (server_only)) THEN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t.relname AND policyname = 'browser_read') THEN
        EXECUTE format('CREATE POLICY browser_read ON public.%I FOR SELECT TO anon, authenticated USING (true)', t.relname);
      END IF;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon, authenticated', t.relname);
    IF t.relname = ANY (server_only) THEN
      EXECUTE format('REVOKE SELECT ON public.%I FROM anon, authenticated', t.relname);
    END IF;
  END LOOP;

  -- Views: read only for browser roles.
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
  LOOP
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon, authenticated', t.relname);
  END LOOP;

  -- Storage: no more anonymous uploads to / deletes from the resources bucket.
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "resources_public_insert" ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS "resources_public_delete" ON storage.objects';
  END IF;
END $$;

-- ============================================================
-- Teacher PINs in the activity log
-- ============================================================
-- Old entries stored the teacher's PIN (teacher_pin, and often performed_by
-- too). Replace a PIN in performed_by with the teacher's name, then clear
-- every stored PIN and refuse new ones.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'activity_logs' AND column_name = 'teacher_pin') THEN
    UPDATE activity_logs l
    SET performed_by = trim(coalesce(t.first_name, '') || ' ' || coalesce(t.last_name, ''))
    FROM teacher_accounts t
    WHERE l.teacher_pin IS NOT NULL
      AND l.performed_by = l.teacher_pin
      AND t.pin = l.teacher_pin
      AND t.school_id = l.school_id;

    UPDATE activity_logs
    SET performed_by = 'Teacher'
    WHERE performed_by ~ '^\s*\d{4,6}\s*$';

    UPDATE activity_logs SET teacher_pin = NULL WHERE teacher_pin IS NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_logs_no_teacher_pin') THEN
      ALTER TABLE activity_logs ADD CONSTRAINT activity_logs_no_teacher_pin CHECK (teacher_pin IS NULL);
    END IF;
  END IF;
END $$;

-- ============================================================
-- Verification (run after this script). Each statement marked "error"
-- must fail with "permission denied" / "row-level security"; each marked
-- "rows" must return data.
--
--   set role anon;
--   select id from marks limit 1;                                   -- rows
--   update marks set score = score where false;                     -- error
--   insert into learners (class_id, name) values (null, 'x');       -- error
--   delete from sessions where false;                               -- error
--   update classes_public set name = name where false;              -- error
--   select * from activity_logs limit 1;                            -- error
--   reset role;
--
-- Tables still writable by browser roles (expect only the requisition ones):
--   select table_name, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and grantee in ('anon', 'authenticated')
--     and privilege_type in ('INSERT', 'UPDATE', 'DELETE') order by 1, 2;
--
-- PINs left in the log (expect 0):
--   select count(*) from activity_logs where teacher_pin is not null or performed_by ~ '^\s*\d{4,6}\s*$';
-- ============================================================
