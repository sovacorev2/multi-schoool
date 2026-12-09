-- EMERGENCY ONLY: undo 027 (re-opens browser writes, i.e. the security hole)
--
-- Use only if 027 was run and the previous app version has to be put back
-- live (the old version writes from the browser). Run the real 027 again as
-- soon as the security release is live. Teacher PINs removed from the
-- activity log are NOT restored.

DO $$
DECLARE
  excluded    text[] := ARRAY['profiles', 'requisitions', 'requisition_items'];
  locked_still text[] := ARRAY['auth_failed_attempts', 'school_credentials', 'payment_transactions',
                               'national_exam_candidates', 'national_exam_results'];
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND NOT (c.relname = ANY (excluded))
      AND NOT (c.relname = ANY (locked_still))
  LOOP
    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS browser_write_insert ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS browser_write_update ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS browser_write_delete ON public.%I', t.relname);
    EXECUTE format('CREATE POLICY browser_write_insert ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (true)', t.relname);
    EXECUTE format('CREATE POLICY browser_write_update ON public.%I FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true)', t.relname);
    EXECUTE format('CREATE POLICY browser_write_delete ON public.%I FOR DELETE TO anon, authenticated USING (true)', t.relname);
  END LOOP;

  -- The old app version reads the activity log from the browser.
  IF to_regclass('public.activity_logs') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON public.activity_logs TO anon, authenticated';
    EXECUTE 'DROP POLICY IF EXISTS browser_read ON public.activity_logs';
    EXECUTE 'CREATE POLICY browser_read ON public.activity_logs FOR SELECT TO anon, authenticated USING (true)';
    EXECUTE 'ALTER TABLE public.activity_logs DROP CONSTRAINT IF EXISTS activity_logs_no_teacher_pin';
  END IF;
END $$;
