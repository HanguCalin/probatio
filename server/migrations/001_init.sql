-- Probatio schema v1. Stores computed features and scores only: no video, audio, images or raw traces.

CREATE TABLE IF NOT EXISTS devices (
    credential_id  text PRIMARY KEY,                 -- base64url WebAuthn credential id
    public_key     bytea NOT NULL,
    sign_count     bigint NOT NULL DEFAULT 0,
    user_handle    text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    last_seen_at   timestamptz
);

CREATE TABLE IF NOT EXISTS sessions (
    id                     uuid PRIMARY KEY,
    nonce                  text NOT NULL,
    trigger                text NOT NULL CHECK (trigger IN ('login', 'payment', 'agent')),
    risk                   text NOT NULL CHECK (risk IN ('low', 'high')),
    actor                  text CHECK (actor IN ('human', 'browser_use', 'smart_bot', 'replay')),
    nickname               text NOT NULL,
    claimed_credential_id  text,
    credential_id          text REFERENCES devices (credential_id),
    returning_device       boolean NOT NULL DEFAULT false,
    requires_passkey       boolean NOT NULL DEFAULT false,
    passkey_verified       boolean NOT NULL DEFAULT false,
    plan                   jsonb NOT NULL,
    traps                  jsonb NOT NULL,
    passive                jsonb,
    trap_fields            jsonb NOT NULL DEFAULT '{}'::jsonb,
    passkey_challenge      bytea,
    passkey_challenge_kind text CHECK (passkey_challenge_kind IN ('register', 'auth')),
    created_at             timestamptz NOT NULL DEFAULT now(),
    finished_at            timestamptz
);
CREATE INDEX IF NOT EXISTS sessions_credential_idx ON sessions (credential_id);

CREATE TABLE IF NOT EXISTS results (
    session_id          uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    test                text NOT NULL CHECK (test IN ('pursuit', 'light_move', 'hand_over_face', 'mirror_hand')),
    features            jsonb NOT NULL,
    client_duration_ms  double precision NOT NULL,
    received_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, test)
);

CREATE TABLE IF NOT EXISTS decisions (
    session_id  uuid PRIMARY KEY REFERENCES sessions (id) ON DELETE CASCADE,
    humanness   double precision NOT NULL,
    decision    text NOT NULL CHECK (decision IN ('pass', 'step_up', 'escalate')),
    families    jsonb NOT NULL,
    reasons     jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE VIEW leaderboard AS
SELECT s.nickname, d.humanness, s.actor, d.created_at
FROM decisions d
JOIN sessions s ON s.id = d.session_id
ORDER BY d.humanness DESC;
