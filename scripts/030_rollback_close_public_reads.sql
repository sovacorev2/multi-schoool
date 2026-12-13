-- EMERGENCY ONLY: undo 030 (learners, marks and teacher details become
-- readable by anyone with the website's public key again).
--
-- Use only if logged-in pages show empty lists after 030. Fix the cause
-- (usually SUPABASE_JWT_SECRET in Vercel) and run 030 again.
-- learner_class_history, audit_logs and admin_settings stay closed: no page
-- reads them.

BEGIN;

DROP POLICY IF EXISTS own_school_read ON public.learners;
DROP POLICY IF EXISTS own_school_read ON public.marks;
DROP POLICY IF EXISTS own_school_read ON public.teacher_assignments;
DROP POLICY IF EXISTS browser_read ON public.learners;
DROP POLICY IF EXISTS browser_read ON public.marks;
DROP POLICY IF EXISTS browser_read ON public.teacher_assignments;
CREATE POLICY browser_read ON public.learners FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY browser_read ON public.marks FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY browser_read ON public.teacher_assignments FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE VIEW public.teacher_accounts_public WITH (security_barrier = false) AS
SELECT id, school_id, email, first_name, last_name, is_active, created_at, updated_at, email_sent, phone_number, max_periods_per_day
FROM public.teacher_accounts;

COMMIT;
