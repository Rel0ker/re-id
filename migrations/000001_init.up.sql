-- re-id: изоляция по организации (аккаунт), несколько OAuth-приложений.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TYPE account_role AS ENUM ('owner', 'admin', 'platform_admin', 'user');

CREATE TYPE app_member_role AS ENUM ('user', 'admin', 'platform_admin');

CREATE TABLE organizations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    slug            TEXT NOT NULL UNIQUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id              UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    email               CITEXT NOT NULL,
    email_verified      BOOLEAN NOT NULL DEFAULT false,
    account_role        account_role NOT NULL DEFAULT 'user',
    password_hash       TEXT,
    totp_secret_enc     BYTEA,
    passkeys_enabled    BOOLEAN NOT NULL DEFAULT false,
    metadata            JSONB NOT NULL DEFAULT '{}',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, email)
);

CREATE INDEX idx_users_org ON users(org_id);

CREATE TABLE applications (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id                      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name                        TEXT NOT NULL,
    client_id                   TEXT NOT NULL UNIQUE,
    client_secret_hash          TEXT,
    redirect_uris               TEXT[] NOT NULL DEFAULT '{}',
    post_logout_redirect_uris   TEXT[] NOT NULL DEFAULT '{}',
    maintenance_mode            BOOLEAN NOT NULL DEFAULT false,
    maintenance_html            TEXT,
    admins_only_login           BOOLEAN NOT NULL DEFAULT false,
    login_methods               JSONB NOT NULL DEFAULT '{}',
    theme                       JSONB NOT NULL DEFAULT '{}',
    risk_policy                 JSONB NOT NULL DEFAULT '{}',
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_applications_org ON applications(org_id);

CREATE TABLE application_memberships (
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id  UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    app_role        app_member_role NOT NULL DEFAULT 'user',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, application_id)
);

CREATE INDEX idx_memberships_app ON application_memberships(application_id);

CREATE TABLE user_identity_links (
    primary_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    linked_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (primary_user_id, linked_user_id),
    CHECK (primary_user_id <> linked_user_id)
);

CREATE TABLE oauth_authorization_codes (
    code                    TEXT PRIMARY KEY,
    client_id               TEXT NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
    user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    redirect_uri            TEXT NOT NULL,
    code_challenge          TEXT,
    code_challenge_method   TEXT,
    scope                   TEXT NOT NULL,
    expires_at              TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_codes_exp ON oauth_authorization_codes(expires_at);

CREATE TABLE oauth_refresh_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id       TEXT NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    scope           TEXT NOT NULL,
    expires_at      TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_refresh_user ON oauth_refresh_tokens(user_id);

CREATE TABLE external_identities (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider        TEXT NOT NULL,
    provider_sub    TEXT NOT NULL,
    raw_profile     JSONB NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_sub)
);

CREATE INDEX idx_external_user ON external_identities(user_id);

CREATE TABLE rate_limit_buckets (
    bucket_key      TEXT PRIMARY KEY,
    window_start    TIMESTAMPTZ NOT NULL,
    count           INT NOT NULL DEFAULT 0
);

CREATE TABLE ip_blocklist (
    cidr            CIDR PRIMARY KEY,
    reason          TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
