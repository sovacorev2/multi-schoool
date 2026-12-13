-- Undo 037: every parent link stops working for good, and the record of which
-- exams were released is lost. Learners, marks and phone numbers stay.
-- To close the pages without losing anything, switch Parent Portal off for the
-- school in the super admin page instead. Safe to run more than once.
BEGIN;
DROP TABLE IF EXISTS public.parent_links;
DROP TABLE IF EXISTS public.national_exam_releases;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS released_at;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS released_by;
ALTER TABLE public.schools DROP COLUMN IF EXISTS feature_parent_portal;
ALTER TABLE public.schools DROP COLUMN IF EXISTS parent_positions;
COMMIT;
NOTIFY pgrst, 'reload schema';
SELECT to_regclass('public.parent_links') IS NULL AS removed;
