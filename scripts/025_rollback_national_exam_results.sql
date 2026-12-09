-- Rollback for 025. DESTROYS all entered KJSEA/KPSEA results.
-- Export them first if any have been entered:
--   select * from national_exam_candidates c join national_exam_results r on r.candidate_id = c.id;
DROP FUNCTION IF EXISTS save_national_exam_entries(uuid, uuid, text, integer, text, jsonb);
DROP TABLE IF EXISTS national_exam_results;
DROP TABLE IF EXISTS national_exam_candidates;
