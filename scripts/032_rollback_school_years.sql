-- Undo 032. Put the release from before 032 back FIRST: the newer one cannot
-- create exams without this table. Forgets which schools have started 2027;
-- exams and marks are not touched.
DROP TABLE IF EXISTS public.school_years;
