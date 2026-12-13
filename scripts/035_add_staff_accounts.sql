-- 035: a personal super admin login for each ShuleTech staff member
--
-- RUN THIS BEFORE the release that uses it goes live. The site that is live
-- now does not read this table, so running it early changes nothing. Safe to
-- run more than once. No existing record is changed or deleted.
-- Undo: scripts/035_rollback_staff_accounts.sql
--
-- Nobody gets a password here. Each person opens /super-admin, chooses "First
-- time, or forgot your password?" and sets their own from an emailed link.
-- The shared password keeps working until the owner turns it off.

CREATE TABLE IF NOT EXISTS public.staff_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE
    CHECK (email ~ '^[a-z0-9][a-z0-9._%+-]*@shuletechsolutions\.co\.ke$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 100),
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'staff')),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'suspended')),
  password_hash text CHECK (password_hash LIKE '$2%'),
  -- Every login cookie carries this key. Changing it logs the person out everywhere.
  session_key uuid NOT NULL DEFAULT gen_random_uuid(),
  -- The current "set your password" link, stored only as a SHA-256 hash.
  link_hash text UNIQUE,
  link_expires_at timestamptz,
  last_login_at timestamptz,
  invited_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Used on the owner's row only: when the shared password was turned off.
  shared_password_off_at timestamptz,
  CHECK (status <> 'active' OR password_hash IS NOT NULL),
  CHECK (role = 'owner' OR shared_password_off_at IS NULL)
);

-- There is exactly one owner.
CREATE UNIQUE INDEX IF NOT EXISTS staff_accounts_one_owner ON public.staff_accounts (role) WHERE role = 'owner';

-- Server only: browsers can neither read nor change it.
ALTER TABLE public.staff_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_accounts TO service_role;

INSERT INTO public.staff_accounts (email, name, role)
VALUES ('levis.mokaya@shuletechsolutions.co.ke', 'Levis Mokaya', 'owner')
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';

-- Check. Expect: levis.mokaya@shuletechsolutions.co.ke, 1, false.
SELECT (SELECT email FROM public.staff_accounts WHERE role = 'owner') AS owner,
       (SELECT count(*) FROM public.staff_accounts) AS people,
       has_table_privilege('anon', 'public.staff_accounts', 'SELECT') AS browsers_can_read;
