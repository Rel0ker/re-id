CREATE TABLE passkeys (
 id bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 credential jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX passkeys_user ON passkeys(user_id);
ALTER TABLE users ADD COLUMN totp_step bigint NOT NULL DEFAULT -1;
