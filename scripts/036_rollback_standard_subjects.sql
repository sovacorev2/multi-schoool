-- Undo 036: forget the standard subject links and the schools' own order.
-- Names, marks, teachers and timetables stay. First put back the release from
-- before 036, because the newer one reads these columns.
DROP INDEX IF EXISTS public.subjects_one_per_standard_code;
ALTER TABLE public.subjects DROP CONSTRAINT IF EXISTS subjects_standard_code_format;
ALTER TABLE public.subjects DROP COLUMN IF EXISTS standard_code;
ALTER TABLE public.subjects DROP COLUMN IF EXISTS sort_order;
NOTIFY pgrst, 'reload schema';
SELECT count(*) = 0 AS removed FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'subjects' AND column_name IN ('standard_code', 'sort_order');
