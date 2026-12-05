-- High-risk actions need a sign-in with a passkey that existed before the session (a fresh one binds nobody).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS passkey_signed_in boolean NOT NULL DEFAULT false;
