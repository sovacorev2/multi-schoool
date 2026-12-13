-- 029: SHULETECH ACADEMY, a virtual school for testing. Made-up data only.
--
-- Run the WHOLE file in the Supabase SQL editor. Run it again at any time to
-- RESET the test school to this starting data. The admin password (set from
-- the super admin page) is kept on a reset; teacher PINs are new each time
-- and are listed in the result.
--
-- Safety:
--  * Everything is in one transaction: any error means nothing changes.
--  * Only ever touches the school whose code is 'shuletech-academy', and
--    stops if that code belongs to a school with another name.
--  * Parent phones look like 0000000001, which is not a valid number, so no
--    SMS or WhatsApp can reach a real person. Siblings share a phone.
--  * Teacher emails use example.com, which is reserved and reaches nobody.
--  * No PIN or password is written in this file.
--
-- Contents: Grades 1 to 9 (East and West in Grades 6 to 9), 390 learners,
-- 16 teachers, three Term 3 exams, KJSEA for Grade 9 EAST and KPSEA for
-- Grade 6 EAST (the WEST streams are left empty to practise entry).

BEGIN;

-- Repeatable "random" number from 0 to 1 for a piece of text.
CREATE OR REPLACE FUNCTION pg_temp.r(t text) RETURNS numeric LANGUAGE sql IMMUTABLE AS
$f$ SELECT (('x' || substr(md5(t), 1, 8))::bit(32)::bigint)::numeric / 4294967295 $f$;

DO $do$
DECLARE
  c_code CONSTANT text := 'shuletech-academy';
  c_name CONSTANT text := 'SHULETECH ACADEMY';
  v_school uuid;
  v_name text;
  v_year integer := extract(year FROM now())::integer;
BEGIN
  SELECT id, name INTO v_school, v_name FROM schools WHERE code = c_code;
  IF v_school IS NOT NULL AND v_name IS DISTINCT FROM c_name THEN
    RAISE EXCEPTION 'Code % belongs to "%", not the test school. Nothing was changed.', c_code, v_name;
  END IF;

  IF v_school IS NULL THEN
    INSERT INTO schools (name, short_name, code, tagline, primary_color, is_active)
    VALUES (c_name, 'SA', c_code, 'Test school: made-up data only', '#0b63ce', true)
    RETURNING id INTO v_school;
  END IF;

  -- No expiry date and no payment amount: never locked, never billed.
  UPDATE schools SET
    is_active = true, subscription_plan = 'premium', subscription_expires_at = NULL,
    payment_amount = NULL, payment_phone_number = NULL,
    feature_report_cards = true, feature_whatsapp_reports = true, feature_bulk_sms = true,
    feature_certificates = true, feature_pin_management = true, feature_timetabling = true,
    feature_exam_hub = true, enable_pin_login = true
  WHERE id = v_school;

  -- ---------- Clear the test school's old data ----------
  DELETE FROM national_exam_candidates WHERE school_id = v_school;
  DELETE FROM marks WHERE session_id IN (
    SELECT s.id FROM sessions s JOIN classes c ON c.id = s.class_id WHERE c.school_id = v_school);
  DELETE FROM marks WHERE learner_id IN (
    SELECT l.id FROM learners l JOIN classes c ON c.id = l.class_id WHERE c.school_id = v_school);
  DELETE FROM sessions WHERE class_id IN (SELECT id FROM classes WHERE school_id = v_school);
  DELETE FROM teacher_assignments WHERE school_id = v_school;
  DELETE FROM learners WHERE class_id IN (SELECT id FROM classes WHERE school_id = v_school);
  DELETE FROM promotion_batches WHERE school_id = v_school;
  DELETE FROM subjects WHERE class_id IN (SELECT id FROM classes WHERE school_id = v_school);
  DELETE FROM classes WHERE school_id = v_school;
  DELETE FROM exam_types WHERE school_id = v_school;
  DELETE FROM teacher_accounts WHERE school_id = v_school;

  -- ---------- Classes ----------
  -- The class password is random and unknown, so nobody can log in with it
  -- until the admin sets one under Access & Passwords.
  INSERT INTO classes (name, school_id, display_order, password)
  SELECT v.name, v_school, v.ord, gen_random_uuid()::text
  FROM (VALUES
    ('Grade 1', 1), ('Grade 2', 2), ('Grade 3', 3), ('Grade 4', 4), ('Grade 5', 5),
    ('Grade 6 EAST', 6), ('Grade 6 WEST', 7), ('Grade 7 EAST', 8), ('Grade 7 WEST', 9),
    ('Grade 8 EAST', 10), ('Grade 8 WEST', 11), ('Grade 9 EAST', 12), ('Grade 9 WEST', 13)
  ) AS v(name, ord);

  -- ---------- Subjects ----------
  INSERT INTO subjects (name, class_id)
  SELECT s.name, c.id
  FROM classes c
  JOIN (VALUES
    ('lower', 'ENGLISH'), ('lower', 'KISWAHILI'), ('lower', 'MATHEMATICS'), ('lower', 'ENVIRONMENTAL ACTIVITIES'),
    ('lower', 'RELIGIOUS EDUCATION'), ('lower', 'CREATIVE ARTS'),
    ('upper', 'ENGLISH'), ('upper', 'KISWAHILI'), ('upper', 'MATHEMATICS'), ('upper', 'SCIENCE & TECHNOLOGY'),
    ('upper', 'AGRICULTURE & NUTRITION'), ('upper', 'SOCIAL STUDIES'), ('upper', 'RELIGIOUS EDUCATION'), ('upper', 'CREATIVE ARTS'),
    ('junior', 'ENGLISH'), ('junior', 'KISWAHILI'), ('junior', 'MATHEMATICS'), ('junior', 'INTEGRATED SCIENCE'),
    ('junior', 'SOCIAL STUDIES'), ('junior', 'RELIGIOUS EDUCATION'), ('junior', 'PRE-TECHNICAL STUDIES'),
    ('junior', 'AGRICULTURE & NUTRITION'), ('junior', 'CREATIVE ARTS & SPORTS')
  ) AS s(band, name)
    ON s.band = CASE WHEN c.display_order <= 3 THEN 'lower' WHEN c.display_order <= 7 THEN 'upper' ELSE 'junior' END
  WHERE c.school_id = v_school
    AND NOT EXISTS (SELECT 1 FROM subjects x WHERE x.class_id = c.id AND x.name = s.name);

  -- ---------- Learners: 30 per class ----------
  -- Learners 301 to 390 are older siblings of learners 1 to 90.
  -- Gender is stored both ways found in real schools ("M" and "Male").
  INSERT INTO learners (name, class_id, school_id, admission_number, gender, parent_phone, status)
  SELECT
    CASE WHEN g.n % 2 = 0 THEN
      (ARRAY['Brian','Kevin','Dennis','Victor','Allan','Felix','Samuel','Peter','Joseph','Daniel','Collins','Ian','Mark','Eric','Moses','Hassan','Yusuf','Elijah','Caleb','Simon'])[(g.n / 2) % 20 + 1]
    ELSE
      (ARRAY['Faith','Mercy','Grace','Joy','Sharon','Brenda','Lilian','Esther','Ruth','Naomi','Cynthia','Diana','Purity','Winnie','Agnes','Amina','Halima','Gloria','Stella','Irene'])[(g.n / 2) % 20 + 1]
    END || ' ' ||
    (ARRAY['Test','Demo','Sample','Trial','Pilot','Mock','Model','Draft','Practice','Virtual'])[(g.n / 40) % 10 + 1] || ' ' ||
    (ARRAY['Wafula','Otieno','Kamau','Mutua','Kiptoo','Njeri','Barasa','Achieng','Mwangi','Chebet','Wekesa','Odhiambo','Kariuki','Musyoka','Rotich','Simiyu','Omondi','Maina','Kilonzo','Cheruiyot','Nekesa','Were','Githinji','Ndunge','Koech','Juma','Abdi','Wanjala','Kosgei'])[g.family % 29 + 1],
    c.id, v_school, 'SA' || lpad(g.n::text, 4, '0'),
    CASE WHEN g.n % 45 = 0 THEN NULL
         WHEN (g.n / 2) % 2 = 0 THEN CASE WHEN g.n % 2 = 0 THEN 'M' ELSE 'F' END
         ELSE CASE WHEN g.n % 2 = 0 THEN 'Male' ELSE 'Female' END END,
    CASE WHEN g.family % 10 = 0 THEN NULL ELSE lpad(g.family::text, 10, '0') END,
    'active'
  FROM (SELECT n, CASE WHEN n > 300 THEN n - 300 ELSE n END AS family FROM generate_series(1, 390) n) g
  JOIN classes c ON c.school_id = v_school AND c.display_order = (g.n - 1) / 30 + 1;

  -- ---------- Teachers ----------
  -- 1 to 13: class teacher of one class each. 14 to 16: subject teachers only.
  -- PINs are unique across ALL schools, so PINs already in use are skipped.
  INSERT INTO teacher_accounts (school_id, email, first_name, last_name, is_active, pin)
  SELECT v_school, 'test.teacher' || t.n || '@example.com', t.first_name, t.last_name, true, p.pin
  FROM (VALUES
    (1,'Alice','Testwell'), (2,'Bernard','Demoson'), (3,'Carol','Sampleton'), (4,'David','Trialman'),
    (5,'Eunice','Pilotti'), (6,'Francis','Mockford'), (7,'Gladys','Modela'), (8,'Henry','Draftson'),
    (9,'Ivy','Practis'), (10,'James','Virtuali'), (11,'Kezia','Testburg'), (12,'Lucas','Demowitz'),
    (13,'Miriam','Samplewood'), (14,'Noah','Mathsonly'), (15,'Olive','Englishonly'), (16,'Paul','Scienceonly')
  ) AS t(n, first_name, last_name)
  JOIN (
    SELECT lpad(x::text, 4, '0') AS pin, row_number() OVER (ORDER BY gen_random_uuid()) AS n
    FROM generate_series(1000, 9999) x
    WHERE NOT EXISTS (SELECT 1 FROM teacher_accounts x2 WHERE x2.pin = lpad(x::text, 4, '0'))
  ) p ON p.n = t.n;

  INSERT INTO teacher_assignments (school_id, user_id, class_id, subject_id, is_active)
  SELECT v_school, t.id, c.id, NULL, true
  FROM classes c JOIN teacher_accounts t
    ON t.school_id = v_school AND t.email = 'test.teacher' || c.display_order || '@example.com'
  WHERE c.school_id = v_school;

  INSERT INTO teacher_assignments (school_id, user_id, class_id, subject_id, is_active)
  SELECT v_school, t.id, c.id, s.id, true
  FROM (VALUES (14, 'MATHEMATICS'), (15, 'ENGLISH'), (16, 'INTEGRATED SCIENCE')) AS a(n, subject)
  JOIN teacher_accounts t ON t.school_id = v_school AND t.email = 'test.teacher' || a.n || '@example.com'
  JOIN classes c ON c.school_id = v_school AND c.display_order >= 8
  JOIN subjects s ON s.class_id = c.id AND s.name = a.subject;

  UPDATE classes c SET teacher_name = t.first_name || ' ' || t.last_name
  FROM teacher_accounts t
  WHERE c.school_id = v_school AND t.school_id = v_school
    AND t.email = 'test.teacher' || c.display_order || '@example.com';

  -- ---------- Exams and marks ----------
  INSERT INTO exam_types (name, school_id, display_order)
  VALUES ('OPENER EXAM', v_school, 1), ('MID TERM EXAM', v_school, 2), ('END TERM EXAM', v_school, 3);

  INSERT INTO sessions (class_id, school_id, exam_type_id, term, year, is_locked)
  SELECT c.id, v_school, e.id, 'Term 3', v_year, false
  FROM classes c CROSS JOIN exam_types e
  WHERE c.school_id = v_school AND e.school_id = v_school;

  -- Each learner has an overall ability, stronger and weaker subjects, and
  -- improves or drops a little between exams. About 1 mark in 50 is missing.
  INSERT INTO marks (session_id, learner_id, subject_id, score, year, term, exam_type_id)
  SELECT s.id, l.id, sub.id,
    round(least(98, greatest(6,
      28 + 52 * (pg_temp.r(l.admission_number || 'a') + pg_temp.r(l.admission_number || 'b')) / 2
      + 24 * (pg_temp.r(l.admission_number || sub.name) - 0.5)
      + (e.display_order - 2) * 10 * (pg_temp.r(l.admission_number || 'trend') - 0.35)
      + 10 * (pg_temp.r(l.admission_number || sub.name || e.name) - 0.5)
      + CASE WHEN l.admission_number LIKE '%7' THEN 16 WHEN l.admission_number LIKE '%3' THEN -14 ELSE 0 END
    ))),
    v_year, 'Term 3', e.id
  FROM learners l
  JOIN classes c ON c.id = l.class_id AND c.school_id = v_school
  JOIN subjects sub ON sub.class_id = c.id
  JOIN sessions s ON s.class_id = c.id
  JOIN exam_types e ON e.id = s.exam_type_id
  WHERE pg_temp.r(l.admission_number || sub.name || e.name || 'absent') > 0.02;

  -- ---------- KJSEA (Grade 9 EAST) and KPSEA (Grade 6 EAST) ----------
  INSERT INTO national_exam_candidates
    (school_id, learner_id, exam, year, class_id, class_name, learner_name, assessment_number, entered_by)
  SELECT v_school, l.id, CASE WHEN c.display_order = 12 THEN 'KJSEA' ELSE 'KPSEA' END, v_year,
    c.id, c.name, l.name, 'TEST' || l.admission_number, 'Test data'
  FROM learners l JOIN classes c ON c.id = l.class_id
  WHERE c.school_id = v_school AND c.display_order IN (6, 12);

  INSERT INTO national_exam_results (candidate_id, subject_code, points, entered_by)
  SELECT n.id, a.code,
    greatest(1, least(a.max_points, ceil(a.max_points * (
      0.15 + 0.6 * pg_temp.r(l.admission_number || 'a') + 0.3 * pg_temp.r(l.admission_number || a.code)))))::smallint,
    'Test data'
  FROM national_exam_candidates n
  JOIN learners l ON l.id = n.learner_id
  JOIN (VALUES
    ('KJSEA','ENG',8), ('KJSEA','KIS',8), ('KJSEA','MAT',8), ('KJSEA','ISC',8), ('KJSEA','SST',8),
    ('KJSEA','REL',8), ('KJSEA','PTS',8), ('KJSEA','AGN',8), ('KJSEA','CAS',8),
    ('KPSEA','ENG',4), ('KPSEA','KIS',4), ('KPSEA','MAT',4), ('KPSEA','ISC',4), ('KPSEA','CSS',4)
  ) AS a(exam, code, max_points) ON a.exam = n.exam
  WHERE n.school_id = v_school;
END
$do$;

COMMIT;

-- The teachers and their new PINs (also shown in the admin portal).
SELECT t.first_name || ' ' || t.last_name AS teacher, t.pin,
  string_agg(c.name || ' - ' || coalesce(s.name, 'class teacher'), ', ' ORDER BY c.display_order) AS assigned_to,
  (SELECT count(*) FROM learners l JOIN classes k ON k.id = l.class_id WHERE k.school_id = sc.id) AS learners_in_school,
  (SELECT count(*) FROM marks m JOIN sessions x ON x.id = m.session_id JOIN classes k ON k.id = x.class_id WHERE k.school_id = sc.id) AS marks_in_school
FROM schools sc
JOIN teacher_accounts t ON t.school_id = sc.id
JOIN teacher_assignments a ON a.user_id = t.id
JOIN classes c ON c.id = a.class_id
LEFT JOIN subjects s ON s.id = a.subject_id
WHERE sc.code = 'shuletech-academy'
GROUP BY sc.id, t.id
ORDER BY min(c.display_order), t.email;
