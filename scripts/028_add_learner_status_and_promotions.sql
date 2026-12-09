-- 028: learner status, class-move history and end-of-year promotion (with undo)
--
-- Run in the Supabase SQL editor BEFORE deploying the release that contains
-- the promotion wizard (the app reads learners.status from that release on).
-- Additive and safe to run more than once. Existing learners all become
-- 'active', so nothing changes until a promotion is run.
-- Rollback: scripts/028_rollback_learner_status_and_promotions.sql
--
-- Design:
--  * learners.status: 'active' (in school), 'completed' (finished the top
--    class, e.g. Grade 9 leavers), 'left' (transferred out). A completed
--    learner keeps their last class, so old marklists and KJSEA results stay
--    attached to the right class; lists of current learners show 'active' only.
--  * learners.class_since_year: see below.
--  * learner_class_history: one row per learner per move, so a past exam can
--    show who was in the class at the time, even after promotion.
--  * promotion_batches: one row per promotion run (or manual move), so a
--    whole run can be undone in one step.
--  * promote_learners / undo_promotion_batch: all-or-nothing database
--    functions, callable only by the app's server (service role).

-- ============================================================
-- 1. Learner status
-- ============================================================
ALTER TABLE learners ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE learners ADD COLUMN IF NOT EXISTS status_changed_at timestamptz;
-- First academic year the learner belongs to their CURRENT class (set by a
-- promotion or move; null = has always been there). A promoted learner is
-- left out of the class's exams from before this year unless they have marks
-- in them, so old marklists show the learners who actually sat them.
ALTER TABLE learners ADD COLUMN IF NOT EXISTS class_since_year integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'learners_status_check') THEN
    ALTER TABLE learners ADD CONSTRAINT learners_status_check CHECK (status IN ('active', 'completed', 'left'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_learners_class_status ON learners (class_id, status);

-- ============================================================
-- 2. Promotion batches and class-move history
-- ============================================================
CREATE TABLE IF NOT EXISTS promotion_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  academic_year integer NOT NULL CHECK (academic_year BETWEEN 2000 AND 2100),
  kind text NOT NULL DEFAULT 'promotion' CHECK (kind IN ('promotion', 'transfer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  moved_count integer NOT NULL DEFAULT 0,
  completed_count integer NOT NULL DEFAULT 0,
  undone_at timestamptz,
  undone_by text
);
CREATE INDEX IF NOT EXISTS idx_promotion_batches_school ON promotion_batches (school_id, created_at DESC);

CREATE TABLE IF NOT EXISTS learner_class_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  batch_id uuid REFERENCES promotion_batches(id) ON DELETE SET NULL,
  academic_year integer,
  from_class_id uuid REFERENCES classes(id) ON DELETE SET NULL,
  to_class_id uuid REFERENCES classes(id) ON DELETE SET NULL,
  from_class_name text,
  to_class_name text,
  from_status text NOT NULL,
  from_class_since_year integer,
  to_status text NOT NULL,
  moved_at timestamptz NOT NULL DEFAULT now(),
  moved_by text,
  undone boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_lch_to_class ON learner_class_history (to_class_id, moved_at);
CREATE INDEX IF NOT EXISTS idx_lch_from_class ON learner_class_history (from_class_id, moved_at);
CREATE INDEX IF NOT EXISTS idx_lch_learner ON learner_class_history (learner_id);
CREATE INDEX IF NOT EXISTS idx_lch_batch ON learner_class_history (batch_id);

-- Batches: server only. History: readable (marklists use it to show who was
-- in a class for a past exam; it holds nothing the learners table does not),
-- never writable from the browser.
ALTER TABLE promotion_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON promotion_batches FROM anon, authenticated;

ALTER TABLE learner_class_history ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON learner_class_history FROM anon, authenticated;
GRANT SELECT ON learner_class_history TO anon, authenticated;
DROP POLICY IF EXISTS learner_class_history_read ON learner_class_history;
CREATE POLICY learner_class_history_read ON learner_class_history FOR SELECT TO anon, authenticated USING (true);

-- ============================================================
-- 3. promote_learners: move/complete many learners in one transaction
-- ============================================================
-- p_moves: [{ "learner_id": uuid, "to_class_id": uuid|null, "to_status": "active"|"completed"|"left" }]
--   to_status 'active'    -> to_class_id required (a class of the same school)
--   to_status 'completed' or 'left' -> learner keeps their current class
-- Only 'active' learners of this school can be moved. Any problem = nothing changes.
CREATE OR REPLACE FUNCTION promote_learners(
  p_school_id uuid,
  p_academic_year integer,
  p_moves jsonb,
  p_actor text,
  p_kind text DEFAULT 'promotion'
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_batch uuid;
  v_move jsonb;
  v_learner record;
  v_to_name text;
  v_to_class_id uuid;
  v_to_status text;
  v_moved integer := 0;
  v_completed integer := 0;
  v_seen uuid[] := ARRAY[]::uuid[];
BEGIN
  IF p_school_id IS NULL OR NOT EXISTS (SELECT 1 FROM schools WHERE id = p_school_id) THEN
    RAISE EXCEPTION 'School not found';
  END IF;
  IF p_academic_year IS NULL OR p_academic_year < 2000 OR p_academic_year > 2100 THEN
    RAISE EXCEPTION 'Invalid academic year';
  END IF;
  IF p_kind NOT IN ('promotion', 'transfer') THEN
    RAISE EXCEPTION 'Invalid kind';
  END IF;
  IF jsonb_typeof(p_moves) <> 'array' OR jsonb_array_length(p_moves) = 0 THEN
    RAISE EXCEPTION 'Nothing to move';
  END IF;
  IF jsonb_array_length(p_moves) > 5000 THEN
    RAISE EXCEPTION 'Too many learners in one run';
  END IF;

  INSERT INTO promotion_batches (school_id, academic_year, kind, created_by)
  VALUES (p_school_id, p_academic_year, p_kind, left(coalesce(p_actor, 'Unknown'), 200))
  RETURNING id INTO v_batch;

  FOR v_move IN SELECT * FROM jsonb_array_elements(p_moves) LOOP
    v_to_status := v_move->>'to_status';
    IF v_to_status NOT IN ('active', 'completed', 'left') THEN
      RAISE EXCEPTION 'Invalid status %', v_to_status;
    END IF;

    SELECT l.id, l.name, l.class_id, l.status, l.class_since_year, c.name AS class_name
      INTO v_learner
      FROM learners l JOIN classes c ON c.id = l.class_id
     WHERE l.id = (v_move->>'learner_id')::uuid AND c.school_id = p_school_id
     FOR UPDATE OF l;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Learner % not found in this school', v_move->>'learner_id';
    END IF;
    IF v_learner.status <> 'active' THEN
      RAISE EXCEPTION 'Learner % is no longer active', v_learner.name;
    END IF;
    IF v_learner.id = ANY (v_seen) THEN
      RAISE EXCEPTION 'Learner % appears twice', v_learner.name;
    END IF;
    v_seen := v_seen || v_learner.id;

    IF v_to_status = 'active' THEN
      v_to_class_id := nullif(v_move->>'to_class_id', '')::uuid;
      SELECT name INTO v_to_name FROM classes WHERE id = v_to_class_id AND school_id = p_school_id;
      IF v_to_class_id IS NULL OR v_to_name IS NULL THEN
        RAISE EXCEPTION 'Target class not found in this school for %', v_learner.name;
      END IF;
      IF v_to_class_id = v_learner.class_id THEN
        RAISE EXCEPTION '% is already in %', v_learner.name, v_to_name;
      END IF;
      -- Promotion at the end of year Y: in the new class from Y+1.
      -- A move during the year (stream transfer): in the new class from Y.
      UPDATE learners
         SET class_id = v_to_class_id, stream_id = NULL,
             class_since_year = CASE WHEN p_kind = 'promotion' THEN p_academic_year + 1 ELSE p_academic_year END
       WHERE id = v_learner.id;
      v_moved := v_moved + 1;
    ELSE
      v_to_class_id := v_learner.class_id;
      v_to_name := v_learner.class_name;
      UPDATE learners SET status = v_to_status, status_changed_at = now() WHERE id = v_learner.id;
      v_completed := v_completed + 1;
    END IF;

    INSERT INTO learner_class_history
      (learner_id, school_id, batch_id, academic_year, from_class_id, to_class_id, from_class_name, to_class_name, from_status, from_class_since_year, to_status, moved_by)
    VALUES
      (v_learner.id, p_school_id, v_batch, p_academic_year, v_learner.class_id,
       v_to_class_id,
       v_learner.class_name,
       v_to_name,
       'active', v_learner.class_since_year, v_to_status, left(coalesce(p_actor, 'Unknown'), 200));
  END LOOP;

  UPDATE promotion_batches SET moved_count = v_moved, completed_count = v_completed WHERE id = v_batch;
  RETURN jsonb_build_object('batch_id', v_batch, 'moved', v_moved, 'completed', v_completed);
END $$;

-- ============================================================
-- 4. undo_promotion_batch: put every learner of a run back
-- ============================================================
-- A learner changed again after the run (moved, deleted, completed) is left
-- alone and counted as skipped.
CREATE OR REPLACE FUNCTION undo_promotion_batch(
  p_school_id uuid,
  p_batch_id uuid,
  p_actor text
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_batch record;
  v_row record;
  v_restored integer := 0;
  v_skipped integer := 0;
BEGIN
  SELECT * INTO v_batch FROM promotion_batches WHERE id = p_batch_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Promotion not found';
  END IF;
  IF v_batch.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'This promotion was already undone';
  END IF;

  FOR v_row IN
    SELECT h.*, l.class_id AS cur_class, l.status AS cur_status
      FROM learner_class_history h
      LEFT JOIN learners l ON l.id = h.learner_id
     WHERE h.batch_id = p_batch_id AND NOT h.undone
     FOR UPDATE OF h
  LOOP
    IF v_row.cur_class IS NOT DISTINCT FROM v_row.to_class_id
       AND v_row.cur_status = v_row.to_status
       AND v_row.from_class_id IS NOT NULL THEN
      UPDATE learners
         SET class_id = v_row.from_class_id,
             status = v_row.from_status,
             class_since_year = v_row.from_class_since_year,
             status_changed_at = CASE WHEN v_row.from_status <> v_row.to_status THEN now() ELSE status_changed_at END
       WHERE id = v_row.learner_id;
      UPDATE learner_class_history SET undone = true WHERE id = v_row.id;
      v_restored := v_restored + 1;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  UPDATE promotion_batches SET undone_at = now(), undone_by = left(coalesce(p_actor, 'Unknown'), 200) WHERE id = p_batch_id;
  RETURN jsonb_build_object('restored', v_restored, 'skipped', v_skipped);
END $$;

REVOKE ALL ON FUNCTION promote_learners(uuid, integer, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION undo_promotion_batch(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION promote_learners(uuid, integer, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION undo_promotion_batch(uuid, uuid, text) TO service_role;

-- ============================================================
-- National exam results (from 025): also accept learners who were in the
-- class during the exam year and were promoted or completed since, so
-- KJSEA/KPSEA results released after the promotion can still be entered.
-- ============================================================
CREATE OR REPLACE FUNCTION save_national_exam_entries(
  p_school_id uuid,
  p_class_id uuid,
  p_exam text,
  p_year integer,
  p_entered_by text,
  p_entries jsonb
) RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_class_name text;
  v_max_points integer;
  v_bad integer;
  v_changed integer := 0;
  v_n integer;
BEGIN
  IF p_exam = 'KJSEA' THEN v_max_points := 8;
  ELSIF p_exam = 'KPSEA' THEN v_max_points := 4;
  ELSE RAISE EXCEPTION 'Unknown exam %', p_exam;
  END IF;

  IF jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Entries must be a JSON array';
  END IF;

  SELECT name INTO v_class_name FROM classes WHERE id = p_class_id AND school_id = p_school_id;
  IF v_class_name IS NULL THEN
    RAISE EXCEPTION 'Class not found for this school';
  END IF;

  -- Points must be whole numbers in range (or null to clear).
  SELECT count(*) INTO v_bad
  FROM jsonb_array_elements(p_entries) e
  WHERE e ? 'subject_code'
    AND jsonb_typeof(e->'points') <> 'null'
    AND (jsonb_typeof(e->'points') <> 'number'
         OR (e->>'points')::numeric <> trunc((e->>'points')::numeric)
         OR (e->>'points')::numeric NOT BETWEEN 1 AND v_max_points);
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'Points must be whole numbers from 1 to %', v_max_points;
  END IF;

  -- Every learner must be in this class now, already be a candidate
  -- recorded under this class, or have been moved out of this class at the
  -- end of the exam year (results come out after the promotion).
  SELECT count(*) INTO v_bad
  FROM (SELECT DISTINCT (e->>'learner_id')::uuid AS learner_id FROM jsonb_array_elements(p_entries) e) x
  WHERE NOT EXISTS (SELECT 1 FROM learners l WHERE l.id = x.learner_id AND l.class_id = p_class_id)
    AND NOT EXISTS (SELECT 1 FROM national_exam_candidates c
                    WHERE c.learner_id = x.learner_id AND c.exam = p_exam AND c.year = p_year
                      AND c.class_id = p_class_id AND c.school_id = p_school_id)
    AND NOT EXISTS (SELECT 1 FROM learner_class_history h
                    WHERE h.learner_id = x.learner_id AND h.from_class_id = p_class_id
                      AND h.school_id = p_school_id AND h.academic_year = p_year AND NOT h.undone);
  IF v_bad > 0 THEN
    RAISE EXCEPTION '% learner(s) do not belong to this class', v_bad;
  END IF;

  -- Make sure each learner has a candidate row (first entry snapshots the
  -- learner name and class). An existing row keeps its original class.
  INSERT INTO national_exam_candidates (school_id, learner_id, exam, year, class_id, class_name, learner_name, entered_by)
  SELECT p_school_id, l.id, p_exam, p_year, p_class_id, v_class_name, l.name, p_entered_by
  FROM (SELECT DISTINCT (e->>'learner_id')::uuid AS learner_id FROM jsonb_array_elements(p_entries) e) x
  JOIN learners l ON l.id = x.learner_id
  ON CONFLICT (learner_id, exam, year) DO NOTHING;

  -- Assessment numbers
  UPDATE national_exam_candidates c
  SET assessment_number = NULLIF(btrim(e->>'assessment_number'), ''),
      entered_by = p_entered_by,
      updated_at = now()
  FROM jsonb_array_elements(p_entries) e
  WHERE e ? 'assessment_number'
    AND c.learner_id = (e->>'learner_id')::uuid AND c.exam = p_exam AND c.year = p_year
    AND c.school_id = p_school_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_changed := v_changed + v_n;

  -- Set results
  INSERT INTO national_exam_results (candidate_id, subject_code, points, entered_by)
  SELECT c.id, e->>'subject_code', (e->>'points')::smallint, p_entered_by
  FROM jsonb_array_elements(p_entries) e
  JOIN national_exam_candidates c
    ON c.learner_id = (e->>'learner_id')::uuid AND c.exam = p_exam AND c.year = p_year AND c.school_id = p_school_id
  WHERE e ? 'subject_code' AND jsonb_typeof(e->'points') = 'number'
  ON CONFLICT (candidate_id, subject_code)
  DO UPDATE SET points = EXCLUDED.points, entered_by = EXCLUDED.entered_by, updated_at = now()
  WHERE national_exam_results.points IS DISTINCT FROM EXCLUDED.points;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_changed := v_changed + v_n;

  -- Clear results
  DELETE FROM national_exam_results r
  USING jsonb_array_elements(p_entries) e, national_exam_candidates c
  WHERE e ? 'subject_code' AND jsonb_typeof(e->'points') = 'null'
    AND c.learner_id = (e->>'learner_id')::uuid AND c.exam = p_exam AND c.year = p_year AND c.school_id = p_school_id
    AND r.candidate_id = c.id AND r.subject_code = e->>'subject_code';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_changed := v_changed + v_n;

  UPDATE national_exam_candidates c
  SET updated_at = now(), entered_by = p_entered_by
  WHERE c.school_id = p_school_id AND c.exam = p_exam AND c.year = p_year
    AND c.learner_id IN (SELECT DISTINCT (e->>'learner_id')::uuid FROM jsonb_array_elements(p_entries) e);

  RETURN v_changed;
END;
$$;

-- Only the server (service_role) may call it. Supabase exposes functions over
-- the public API, and EXECUTE is granted to PUBLIC by default.
REVOKE ALL ON FUNCTION save_national_exam_entries(uuid, uuid, text, integer, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION save_national_exam_entries(uuid, uuid, text, integer, text, jsonb) TO service_role;

-- Check (expect: status column, 2 tables, 2 functions):
--   select count(*) from information_schema.columns where table_name = 'learners' and column_name = 'status';
--   select to_regclass('public.promotion_batches'), to_regclass('public.learner_class_history');
--   select proname from pg_proc where proname in ('promote_learners', 'undo_promotion_batch');
