-- 037: parent pages (each child's results behind a private link)
--
-- Run in the Supabase SQL editor, before or after the release goes live: the
-- pages stay off until it has run. Safe to run more than once. It deletes
-- nothing and changes no marks. Undo: scripts/037_rollback_parent_portal.sql
--
--  * schools.feature_parent_portal: the switch per school, OFF at first.
--  * schools.parent_positions: show positions to parents, ON at first.
--  * sessions.released_at: parents see an exam only once it is released.
--  * national_exam_releases: the same for KJSEA and KPSEA, per class and year.
--  * parent_links: one private link per child. Server only.

BEGIN;

ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS feature_parent_portal boolean NOT NULL DEFAULT false;
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS parent_positions boolean NOT NULL DEFAULT true;

ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS released_at timestamptz;
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS released_by text;

CREATE TABLE IF NOT EXISTS public.national_exam_releases (
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  exam text NOT NULL CHECK (exam IN ('KJSEA', 'KPSEA')),
  year integer NOT NULL CHECK (year BETWEEN 2022 AND 2100),
  released_at timestamptz NOT NULL DEFAULT now(),
  released_by text,
  PRIMARY KEY (class_id, exam, year)
);

-- phone: the parent's number when the link was made. If the learner's number
-- changes, the link stops working and the next one sent is new.
CREATE TABLE IF NOT EXISTS public.parent_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL UNIQUE REFERENCES public.learners(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (token ~ '^[0-9A-Za-z]{20}$'),
  phone text NOT NULL CHECK (phone ~ '^254[17][0-9]{8}$'),
  wrong_tries smallint NOT NULL DEFAULT 0 CHECK (wrong_tries >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  last_opened_at timestamptz
);

-- No policies on purpose: browsers can do nothing here, only our server.
ALTER TABLE public.national_exam_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.national_exam_releases, public.parent_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.national_exam_releases, public.parent_links TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expect: columns_added = 4, schools_on = 0 (the first time), public_can_read = false.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (table_name, column_name) IN (('schools', 'feature_parent_portal'), ('schools', 'parent_positions'),
                                        ('sessions', 'released_at'), ('sessions', 'released_by'))) AS columns_added,
  (SELECT count(*) FROM public.schools WHERE feature_parent_portal) AS schools_on,
  has_table_privilege('anon', 'public.parent_links', 'SELECT') AS public_can_read;
