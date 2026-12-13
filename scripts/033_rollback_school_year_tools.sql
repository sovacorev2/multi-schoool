-- Undo 033. The New School Year page then shows an error for missing marks
-- and year corrections; nothing else is affected. Changes no data.
DROP FUNCTION IF EXISTS public.school_exam_progress(uuid, integer);
DROP FUNCTION IF EXISTS public.set_exam_year(uuid, uuid, integer);
