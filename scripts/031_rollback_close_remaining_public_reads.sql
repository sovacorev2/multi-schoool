-- Undo of 031. EMERGENCY ONLY: makes school payment details, exam sessions,
-- subjects, timetables and class teacher names public again. Learners and
-- marks stay protected (030). Safe to run more than once.

BEGIN;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sessions', 'subjects', 'teacher_deadline_overrides', 'resources',
                           'timetable_entries', 'timetable_settings', 'timetable_breaks', 'timetable_blocked_windows'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS own_school_read ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS logged_in_read ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS browser_read ON public.%I', t);
    EXECUTE format('CREATE POLICY browser_read ON public.%I FOR SELECT TO anon, authenticated USING (true)', t);
  END LOOP;
END $$;

CREATE OR REPLACE VIEW public.classes_public AS
SELECT id, name, code, display_order, teacher_name, created_at, school_id
FROM public.classes;

GRANT SELECT ON public.schools TO anon, authenticated;

COMMIT;
