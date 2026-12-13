-- 032: which school year each school has started
--
-- RUN THIS BEFORE the release that contains it goes live (the release reads
-- this table before creating an exam). The site that is live today ignores
-- it. Safe to run more than once. It changes no existing data.
-- Undo: scripts/032_rollback_school_years.sql
--
-- Teachers can only create exams up to the year their school admin has
-- started. Every school registered before 2027 begins in 2026. A school
-- registered later has no row here and is in the year it registered.

BEGIN;

CREATE TABLE IF NOT EXISTS public.school_years (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  year integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  started_at timestamptz NOT NULL DEFAULT now(),
  started_by text,
  PRIMARY KEY (school_id, year)
);

-- Only the app's server reads or writes it.
ALTER TABLE public.school_years ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_years FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_years TO service_role;

INSERT INTO public.school_years (school_id, year, started_by)
SELECT id, 2026, 'Migration 032' FROM public.schools
WHERE created_at IS NULL OR created_at < '2027-01-01'
ON CONFLICT DO NOTHING;

COMMIT;

-- Check. Expect: the two counts equal, then false.
SELECT (SELECT count(*) FROM public.schools)                               AS schools,
       (SELECT count(DISTINCT school_id) FROM public.school_years)         AS schools_with_a_year,
       has_table_privilege('anon', 'public.school_years', 'SELECT')        AS visitor_can_read;
