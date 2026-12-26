ALTER TABLE sessions ADD COLUMN method text NOT NULL DEFAULT 'legacy';
ALTER TABLE oauth_authorization_codes ADD COLUMN sid uuid REFERENCES sessions ON DELETE CASCADE, ADD COLUMN nonce text;
ALTER TABLE oauth_refresh_tokens ADD COLUMN sid uuid REFERENCES sessions ON DELETE CASCADE;
CREATE TABLE access_tokens (
 digest text PRIMARY KEY, sid uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
 client_id text NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
 scope text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE login_challenges (
 digest text PRIMARY KEY, details jsonb NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX challenge_exp ON login_challenges(expires_at);
CREATE TABLE login_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(), event text NOT NULL, subject uuid, client_id text
);
