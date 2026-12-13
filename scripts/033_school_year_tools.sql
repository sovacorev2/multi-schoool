-- 033: tools for the New School Year page
--
-- RUN THIS BEFORE the release that contains it goes live. Needs 032. The
-- site that is live today ignores it. Safe to run more than once. Running it
-- changes no data: it only adds two functions, callable by our server alone.
-- Undo: scripts/033_rollback_school_year_tools.sql
--
--  * school_exam_progress: for each exam of a school in one year, how many
--    learners sat it, and how many subjects have no marks or only some.
--  * set_exam_year: corrects the year of an exam entered under the wrong
--    one. Every mark carries a copy of the year, so the exam and its marks
--    change together, or nothing does.

BEGIN;

CREATE OR REPLACE FUNCTION public.school_exam_progress(p_school_id uuid, p_year integer)
RETURNS TABLE (session_id uuid, learners_sat integer, subjects_total integer, subjects_empty integer, subjects_partial integer)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH exams AS (
    SELECT s.id, s.class_id FROM sessions s JOIN classes c ON c.id = s.class_id
    WHERE c.school_id = p_school_id AND s.year = p_year AND s.exam_type_id IS NOT NULL
  ),
  entered AS (
    SELECT m.session_id, m.subject_id, m.learner_id FROM marks m
    WHERE m.session_id IN (SELECT id FROM exams) AND m.score IS NOT NULL
  ),
  sat AS (SELECT e.session_id, count(DISTINCT e.learner_id) AS n FROM entered e GROUP BY 1),
  per_subject AS (SELECT e.session_id, e.subject_id, count(DISTINCT e.learner_id) AS n FROM entered e GROUP BY 1, 2)
  SELECT x.id,
         coalesce(max(sat.n), 0)::integer,
         count(sb.id)::integer,
         count(sb.id) FILTER (WHERE ps.n IS NULL)::integer,
         count(sb.id) FILTER (WHERE ps.n < sat.n)::integer
  FROM exams x
  LEFT JOIN subjects sb ON sb.class_id = x.class_id
  LEFT JOIN sat ON sat.session_id = x.id
  LEFT JOIN per_subject ps ON ps.session_id = x.id AND ps.subject_id = sb.id
  GROUP BY x.id
$$;

CREATE OR REPLACE FUNCTION public.set_exam_year(p_school_id uuid, p_session_id uuid, p_year integer)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_exam record;
  v_marks integer;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'Choose a valid year';
  END IF;
  SELECT s.id, s.class_id, s.exam_type_id, s.term INTO v_exam
    FROM sessions s JOIN classes c ON c.id = s.class_id
   WHERE s.id = p_session_id AND c.school_id = p_school_id AND s.exam_type_id IS NOT NULL
     FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exam not found';
  END IF;
  IF EXISTS (SELECT 1 FROM sessions o
              WHERE o.class_id = v_exam.class_id AND o.exam_type_id = v_exam.exam_type_id
                AND o.term = v_exam.term AND o.year = p_year AND o.id <> v_exam.id) THEN
    RAISE EXCEPTION 'This class already has that exam in %', p_year;
  END IF;
  UPDATE sessions SET year = p_year WHERE id = v_exam.id;
  UPDATE marks SET year = p_year WHERE session_id = v_exam.id;
  GET DIAGNOSTICS v_marks = ROW_COUNT;
  RETURN v_marks;
END $$;

REVOKE ALL ON FUNCTION public.school_exam_progress(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_exam_year(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_exam_progress(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_exam_year(uuid, uuid, integer) TO service_role;

COMMIT;

-- Check. Expect: false, false, true, true.
SELECT has_function_privilege('anon', 'public.school_exam_progress(uuid, integer)', 'EXECUTE')         AS visitor_progress,
       has_function_privilege('anon', 'public.set_exam_year(uuid, uuid, integer)', 'EXECUTE')          AS visitor_set_year,
       has_function_privilege('service_role', 'public.school_exam_progress(uuid, integer)', 'EXECUTE') AS server_progress,
       has_function_privilege('service_role', 'public.set_exam_year(uuid, uuid, integer)', 'EXECUTE')  AS server_set_year;
