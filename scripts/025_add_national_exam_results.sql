-- 025: KJSEA / KPSEA national assessment results
--
-- Run in the Supabase SQL editor. Safe to run more than once. Can run before
-- or after the code deploy: nothing existing reads or writes these tables.
-- Rollback: scripts/025_rollback_national_exam_results.sql
--
-- Design (see lib/national-exams.ts):
--  * Results are points per learning area (KJSEA 1-8, KPSEA 1-4), not marks,
--    so they live outside `marks` and never pass through the 0-100 grading.
--  * Tied to the learner + exam + year, NOT to the learner's current class,
--    so promoting Grade 8 into Grade 9 (or Grade 9 out) cannot hide them.
--  * The class and learner name at the time of the exam are kept, and
--    results survive the learner record being deleted later.
--  * No anon/authenticated access at all. Every read and write goes through
--    server actions (service role) that check a signed admin/teacher login
--    for the right school and class.

-- ============================================================
-- 1. Candidates: one row per learner per exam per year
-- ============================================================
CREATE TABLE IF NOT EXISTS national_exam_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  learner_id uuid REFERENCES learners(id) ON DELETE SET NULL,
  exam text NOT NULL CHECK (exam IN ('KJSEA', 'KPSEA')),
  year integer NOT NULL CHECK (year BETWEEN 2022 AND 2100),
  class_id uuid REFERENCES classes(id) ON DELETE SET NULL,
  class_name text NOT NULL,
  learner_name text NOT NULL,
  assessment_number text CHECK (assessment_number IS NULL OR char_length(assessment_number) <= 40),
  entered_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT national_exam_candidates_learner_exam_year_key UNIQUE (learner_id, exam, year)
);

CREATE INDEX IF NOT EXISTS idx_nec_school_exam_year ON national_exam_candidates (school_id, exam, year);
CREATE INDEX IF NOT EXISTS idx_nec_class_exam_year ON national_exam_candidates (class_id, exam, year);

-- ============================================================
-- 2. Results: one row per candidate per learning area
-- ============================================================
CREATE TABLE IF NOT EXISTS national_exam_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES national_exam_candidates(id) ON DELETE CASCADE,
  subject_code text NOT NULL CHECK (subject_code ~ '^[A-Z]{2,5}$'),
  points smallint NOT NULL CHECK (points BETWEEN 1 AND 8),
  entered_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT national_exam_results_candidate_subject_key UNIQUE (candidate_id, subject_code)
);
-- The unique constraint's index already covers lookups by candidate_id.

-- ============================================================
-- 3. Lock both tables to the server only
-- ============================================================
ALTER TABLE national_exam_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE national_exam_results ENABLE ROW LEVEL SECURITY;
-- Deliberately NO policies: anon/authenticated can do nothing. service_role
-- (server actions) bypasses RLS. Revokes are belt and braces on top.
REVOKE ALL ON national_exam_candidates FROM anon, authenticated;
REVOKE ALL ON national_exam_results FROM anon, authenticated;

-- ============================================================
-- 4. Save a batch of entries in ONE transaction
-- ============================================================
-- p_entries is a JSON array. Each element is one of:
--   {"learner_id": "...", "subject_code": "ENG", "points": 7}     set a result
--   {"learner_id": "...", "subject_code": "ENG", "points": null}  clear it
--   {"learner_id": "...", "assessment_number": "12345678"}        set/clear number
-- Every learner must belong to p_class_id (now, or when first entered), and
-- the class must belong to p_school_id. Any bad element rejects the whole
-- batch, so a save is never half-applied. Learning-area codes and points
-- are validated again in the server action against lib/national-exams.ts.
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

  -- Every learner must be in this class now, or already be a candidate
  -- recorded under this class (results stay editable after promotion).
  SELECT count(*) INTO v_bad
  FROM (SELECT DISTINCT (e->>'learner_id')::uuid AS learner_id FROM jsonb_array_elements(p_entries) e) x
  WHERE NOT EXISTS (SELECT 1 FROM learners l WHERE l.id = x.learner_id AND l.class_id = p_class_id)
    AND NOT EXISTS (SELECT 1 FROM national_exam_candidates c
                    WHERE c.learner_id = x.learner_id AND c.exam = p_exam AND c.year = p_year
                      AND c.class_id = p_class_id AND c.school_id = p_school_id);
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

-- ============================================================
-- Verification (expect errors from the first two, then 0 rows):
--   set role anon;
--   select * from national_exam_results limit 1;   -- permission denied
--   select save_national_exam_entries(null, null, 'KJSEA', 2026, null, '[]'); -- permission denied
--   reset role;
--   select count(*) from national_exam_candidates;
-- ============================================================
