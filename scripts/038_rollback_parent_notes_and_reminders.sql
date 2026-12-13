-- Undo 038: every message written to parents and the reminder record are lost.
-- Links, released exams, marks and phone numbers stay. Safe to run more than once.
BEGIN;
DROP TABLE IF EXISTS public.parent_class_notes;
DROP TABLE IF EXISTS public.parent_learner_notes;
DROP TABLE IF EXISTS public.parent_reminders;
COMMIT;
NOTIFY pgrst, 'reload schema';
SELECT to_regclass('public.parent_class_notes') IS NULL AS removed;
