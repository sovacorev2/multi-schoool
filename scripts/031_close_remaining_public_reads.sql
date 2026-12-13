-- 031: SECURITY - school payment details, exams, subjects and timetables
-- are no longer public
--
-- RUN THIS ONLY AFTER the release that contains it is live AND checked.
-- Needs 030. Safe to run more than once. It changes no data.
-- Undo: scripts/031_rollback_close_remaining_public_reads.sql
--
-- After 030, anyone holding the website's public key could still read every
-- school's payment phone, amount, email and subscription, and all exam
-- sessions, subjects, timetables and class teacher names. Now:
--  * schools: only the columns the login pages show (the same list as
--    lib/school-fields.ts). The rest comes from our server after login.
--  * sessions, subjects, timetables, deadline extensions: only rows of the
--    school named in the request's school pass (see 030).
--  * class teacher names: only with a pass of that school. Class names stay
--    public, because the login page lists them.
--  * resources: only with a school pass, whichever the school.
--
-- The app's server (service_role) and this SQL editor are not affected.

BEGIN;

-- Every existing read rule on these tables goes, whatever its name.
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public' AND cmd IN ('SELECT', 'ALL')
      AND tablename IN ('sessions', 'subjects', 'teacher_deadline_overrides', 'resources',
                        'timetable_entries', 'timetable_settings', 'timetable_breaks', 'timetable_blocked_windows')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sessions', 'timetable_entries', 'timetable_settings', 'timetable_breaks', 'timetable_blocked_windows'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_school_read ON public.%I FOR SELECT TO anon, authenticated USING (school_id = (SELECT public.pass_school_id()))', t);
  END LOOP;
END $$;

-- subjects.school_id is empty on nearly every row, so the class decides.
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_school_read ON public.subjects FOR SELECT TO anon, authenticated
  USING (class_id IN (SELECT c.id FROM public.classes_public c WHERE c.school_id = (SELECT public.pass_school_id())));

ALTER TABLE public.teacher_deadline_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_school_read ON public.teacher_deadline_overrides FOR SELECT TO anon, authenticated
  USING (session_id IN (SELECT s.id FROM public.sessions s WHERE s.school_id = (SELECT public.pass_school_id())));

-- One library shared by every school.
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
CREATE POLICY logged_in_read ON public.resources FOR SELECT TO anon, authenticated
  USING ((SELECT public.pass_school_id()) IS NOT NULL);

-- Same columns as before (024), and the same type for teacher_name whatever
-- it is. The view runs with its owner's rights.
DO $$
BEGIN
  EXECUTE format($v$
    CREATE OR REPLACE VIEW public.classes_public AS
    SELECT id, name, code, display_order,
           (CASE WHEN current_user NOT IN ('anon', 'authenticated')
                   OR school_id = (SELECT public.pass_school_id())
                 THEN teacher_name END)::%s AS teacher_name,
           created_at, school_id
    FROM public.classes$v$,
    (SELECT format_type(atttypid, atttypmod) FROM pg_attribute
     WHERE attrelid = 'public.classes_public'::regclass AND attname = 'teacher_name'));
END $$;

REVOKE SELECT ON public.schools FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, short_name, code, tagline, logo_url, primary_color, is_active, feature_report_cards, feature_whatsapp_reports, feature_bulk_sms, feature_certificates, feature_pin_management, feature_timetabling, feature_exam_hub, enable_pin_login, pin_login_enabled_at)
  ON public.schools TO anon, authenticated;

COMMIT;

-- Check: what a visitor with no login can see now.
-- Expect 0 in the first six columns, then false, then the number of schools.
BEGIN;
SET LOCAL ROLE anon;
SELECT (SELECT count(*) FROM public.sessions)                                     AS sessions,
       (SELECT count(*) FROM public.subjects)                                     AS subjects,
       (SELECT count(*) FROM public.timetable_entries)                            AS timetable_entries,
       (SELECT count(*) FROM public.teacher_deadline_overrides)                   AS deadline_extensions,
       (SELECT count(*) FROM public.resources)                                    AS resources,
       (SELECT count(teacher_name) FROM public.classes_public)                    AS class_teacher_names,
       has_column_privilege('anon', 'public.schools', 'payment_phone_number', 'SELECT') AS payment_phone_readable,
       (SELECT count(id) FROM public.schools)                                     AS schools;
COMMIT;
