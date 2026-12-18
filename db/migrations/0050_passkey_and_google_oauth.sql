-- 0050: Passwordless agency sign-in.
--   passkey_credentials : WebAuthn credentials (Touch ID / fingerprint).
--   oauth_accounts      : external identity links (Google).
-- Both are auth tables: the RLS app role gets no access (see 0015). The web
-- server reads them through the admin connection before an identity exists.

BEGIN;

CREATE TABLE IF NOT EXISTS passkey_credentials (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,          -- base64url, as returned by the authenticator
    public_key    BYTEA NOT NULL,                -- COSE public key
    counter       BIGINT NOT NULL DEFAULT 0,
    transports    TEXT[] NOT NULL DEFAULT '{}',
    device_label  TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_passkey_credentials_user ON passkey_credentials (user_id);
ALTER TABLE passkey_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON passkey_credentials FROM omni_app;

CREATE TABLE IF NOT EXISTS oauth_accounts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider            TEXT NOT NULL CHECK (provider IN ('google')),
    provider_account_id TEXT NOT NULL,          -- Google 'sub'
    email               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, provider_account_id)
);
CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user ON oauth_accounts (user_id);
ALTER TABLE oauth_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oauth_accounts FROM omni_app;

COMMIT;
