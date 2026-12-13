-- Undo 035: remove the personal super admin logins. Everyone's personal login
-- is deleted and the shared password works again, even if it was turned off.
DROP TABLE IF EXISTS public.staff_accounts;
NOTIFY pgrst, 'reload schema';
SELECT to_regclass('public.staff_accounts') IS NULL AS removed;
