-- ───────────────────────────────────────────────────────────────────────────
-- 026: invite-only sign-up
--
-- /sign-up took an email, a password and a name and handed out a working
-- `member` account to anyone who had the URL — no invite, no verification, no
-- domain restriction. That was tolerable while every account belonged to
-- someone in the office. It stops being tolerable the moment an external
-- supplier (Chuong's team) has a login, because the same open door would let
-- anyone else in beside them.
--
-- An account now needs an invite an admin created. The invite carries the role,
-- so a supplier account can only ever be made deliberately, and it is bound to
-- one email address so the link cannot be passed around.
--
-- Safe to re-run.
-- ───────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS user_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text        NOT NULL,
  role        varchar(20) NOT NULL DEFAULT 'member',
  token       text        NOT NULL UNIQUE,
  invited_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  accepted_at timestamptz,
  revoked_at  timestamptz
);

-- Mirrors users_role_check: an invite can never carry a role the users table
-- would refuse, which would otherwise fail only at the moment of sign-up.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_invites_role_check'
  ) THEN
    ALTER TABLE user_invites
      ADD CONSTRAINT user_invites_role_check
      CHECK (role IN ('admin', 'pm', 'supplier', 'client', 'member'));
  END IF;
END $$;

-- Lookup by token on every sign-up attempt.
CREATE UNIQUE INDEX IF NOT EXISTS user_invites_token_idx ON user_invites (token);

-- The team page lists open invites per address; email is matched case-folded
-- because people type their own address however they please.
CREATE INDEX IF NOT EXISTS user_invites_email_idx ON user_invites (lower(email));

-- At most one invite outstanding per address, so a second invite to the same
-- person replaces the first rather than leaving two live links.
CREATE UNIQUE INDEX IF NOT EXISTS user_invites_open_email_idx
  ON user_invites (lower(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
