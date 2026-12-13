-- 038: messages from the teacher on the parent pages, and reminders to
-- parents who have not opened them
--
-- Run in the Supabase SQL editor after 037, before or after the release goes
-- live: until it has run, the messages and reminders stay hidden and everything
-- else works. Safe to run more than once. Deletes nothing, changes no marks.
-- Undo: scripts/038_rollback_parent_notes_and_reminders.sql
--
--  * parent_class_notes: one message to all parents of a class, per exam.
--  * parent_learner_notes: a message about one child, per exam.
--  * parent_reminders: the last reminder sent, so nobody is reminded twice a day.

BEGIN;

CREATE TABLE IF NOT EXISTS public.parent_class_notes (
  session_id uuid PRIMARY KEY REFERENCES public.sessions(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  signed_as text NOT NULL CHECK (signed_as IN ('teacher', 'school')),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.parent_learner_notes (
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL REFERENCES public.learners(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  signed_as text NOT NULL CHECK (signed_as IN ('teacher', 'school')),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, learner_id)
);

CREATE TABLE IF NOT EXISTS public.parent_reminders (
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL REFERENCES public.learners(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp')),
  sent_by text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, learner_id)
);

-- Deleting a learner looks here by learner.
CREATE INDEX IF NOT EXISTS parent_learner_notes_learner ON public.parent_learner_notes (learner_id);
CREATE INDEX IF NOT EXISTS parent_reminders_learner ON public.parent_reminders (learner_id);

-- No policies on purpose: browsers can do nothing here, only our server.
ALTER TABLE public.parent_class_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_learner_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parent_class_notes, public.parent_learner_notes, public.parent_reminders FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.parent_class_notes, public.parent_learner_notes, public.parent_reminders TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expect: tables_added = 3, public_can_read = false.
SELECT
  (SELECT count(*) FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('parent_class_notes', 'parent_learner_notes', 'parent_reminders')) AS tables_added,
  has_table_privilege('anon', 'public.parent_class_notes', 'SELECT')
    OR has_table_privilege('anon', 'public.parent_learner_notes', 'SELECT')
    OR has_table_privilege('anon', 'public.parent_reminders', 'SELECT') AS public_can_read;
