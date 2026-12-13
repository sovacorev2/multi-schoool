-- 030: SECURITY - learners, marks and teacher details are no longer public
--
-- RUN THIS ONLY AFTER the school pass release is live AND confirmed working
-- (SUPABASE_JWT_SECRET set in Vercel). Running it first empties every class
-- list, marks page, marklist and report card until the release is live.
-- Safe to run more than once. It changes no data.
-- Undo: scripts/030_rollback_close_public_reads.sql (re-opens public reading).
--
-- Until now anyone holding the website's public key could read these tables
-- for every school. Now a browser read returns rows only when the request
-- carries a school pass, and only that school's rows. The pass is a token
-- our server signs from the login cookie (lib/server/read-pass.ts).
--
-- The app's server (service_role) and this SQL editor are not affected.

BEGIN;

-- The school named in the request's signed token, or null when there is none.
CREATE OR REPLACE FUNCTION public.pass_school_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'school_id', '')::uuid
$$;

-- Every existing read rule on these tables goes, whatever its name: one
-- leftover "anyone may read" rule would keep the table open.
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public' AND cmd IN ('SELECT', 'ALL')
      AND tablename IN ('learners', 'marks', 'teacher_assignments',
                        'learner_class_history', 'audit_logs', 'admin_settings')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

ALTER TABLE public.learners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;

-- "(SELECT pass_school_id())" is worked out once per query, not once per row.
CREATE POLICY own_school_read ON public.learners FOR SELECT TO anon, authenticated
  USING (school_id = (SELECT public.pass_school_id()));

CREATE POLICY own_school_read ON public.teacher_assignments FOR SELECT TO anon, authenticated
  USING (school_id = (SELECT public.pass_school_id()));

-- marks.school_id is empty on nearly every row, so the exam session decides.
CREATE POLICY own_school_read ON public.marks FOR SELECT TO anon, authenticated
  USING (session_id IN (SELECT s.id FROM public.sessions s WHERE s.school_id = (SELECT public.pass_school_id())));

-- A view runs with its owner's rights and skips the rules above, so the
-- school check is inside it. Same columns as before (024): no PIN, no password.
CREATE OR REPLACE VIEW public.teacher_accounts_public WITH (security_barrier = true) AS
SELECT id, school_id, email, first_name, last_name, is_active, created_at, updated_at, email_sent, phone_number, max_periods_per_day
FROM public.teacher_accounts
WHERE current_user NOT IN ('anon', 'authenticated')
   OR school_id = (SELECT public.pass_school_id());

-- No page reads these from the browser.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['learner_class_history', 'audit_logs', 'admin_settings'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- Check: what a visitor with no login can see now. Expect 0 in every column.
BEGIN;
SET LOCAL ROLE anon;
SELECT (SELECT count(*) FROM public.learners)                AS learners,
       (SELECT count(*) FROM public.marks)                   AS marks,
       (SELECT count(*) FROM public.teacher_assignments)     AS teacher_assignments,
       (SELECT count(*) FROM public.teacher_accounts_public) AS teachers;
COMMIT;
