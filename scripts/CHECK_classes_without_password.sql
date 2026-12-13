-- READ ONLY, changes nothing. Classes that have no password, by school.
-- Their teachers cannot log in with a class password until the school admin
-- sets one under Access & Passwords. PIN logins are not affected.
SELECT s.name AS school, s.is_active AS active, s.enable_pin_login AS uses_pins,
       count(*) AS classes_without_password, string_agg(c.name, ', ' ORDER BY c.display_order) AS classes
FROM public.classes c JOIN public.schools s ON s.id = c.school_id
WHERE c.password IS NULL OR c.password = ''
GROUP BY 1, 2, 3 ORDER BY 1;
