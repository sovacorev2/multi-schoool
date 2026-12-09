-- Rollback for 028. Undo any promotion you want reversed FIRST (from the
-- admin portal): this script does not move learners back. It removes the
-- promotion history and the learner status column (completed learners
-- become ordinary learners of their last class again). The app release
-- with the promotion wizard must be rolled back before running this.
-- Put back the 025 version of the national exam save function (the 028
-- version reads learner_class_history, which is dropped below).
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

DROP FUNCTION IF EXISTS undo_promotion_batch(uuid, uuid, text);
DROP FUNCTION IF EXISTS promote_learners(uuid, integer, jsonb, text, text);
DROP TABLE IF EXISTS learner_class_history;
DROP TABLE IF EXISTS promotion_batches;
DROP INDEX IF EXISTS idx_learners_class_status;
ALTER TABLE learners DROP CONSTRAINT IF EXISTS learners_status_check;
ALTER TABLE learners DROP COLUMN IF EXISTS status_changed_at;
ALTER TABLE learners DROP COLUMN IF EXISTS class_since_year;
ALTER TABLE learners DROP COLUMN IF EXISTS status;
