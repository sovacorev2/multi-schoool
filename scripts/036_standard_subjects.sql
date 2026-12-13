-- 036: link each class subject to the standard subject list, and keep the
-- school's own subject order
--
-- RUN THIS BEFORE the release that uses it goes live. The site that is live
-- now does not read these columns, so running it early changes nothing. Safe
-- to run more than once. No name, mark, teacher or timetable is changed.
-- Undo: scripts/036_rollback_standard_subjects.sql
--
-- Every subject starts empty: the school admin confirms the matches and sets
-- the order on Admin Portal > Subjects. Until then everything lines up by
-- name, in A to Z order, exactly as it does today.

-- Codes are listed in lib/standard-subjects.ts. OTHER means the admin said
-- the subject is not on the standard list.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS standard_code text;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS sort_order integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subjects_standard_code_format') THEN
    ALTER TABLE public.subjects ADD CONSTRAINT subjects_standard_code_format
      CHECK (standard_code ~ '^[A-Z]+(_[A-Z]+)*$');
  END IF;
END $$;

-- Two subjects of one class can never be the same standard subject.
CREATE UNIQUE INDEX IF NOT EXISTS subjects_one_per_standard_code
  ON public.subjects (class_id, standard_code)
  WHERE standard_code <> 'OTHER';

NOTIFY pgrst, 'reload schema';

-- Expect: columns_added = 2, subjects = every subject, linked = 0 the first time.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subjects'
      AND column_name IN ('standard_code', 'sort_order')) AS columns_added,
  (SELECT count(*) FROM public.subjects) AS subjects,
  (SELECT count(standard_code) FROM public.subjects) AS linked;
