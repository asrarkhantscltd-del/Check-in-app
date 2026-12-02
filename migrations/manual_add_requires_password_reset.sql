-- Adds the persisted "requires_password_reset" flag to the users table.
-- Needed for the forgotten-password flow: when a temporary password is issued
-- the user must be forced to set a real password on next login.
-- Safe to run more than once.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS requires_password_reset boolean NOT NULL DEFAULT false;
