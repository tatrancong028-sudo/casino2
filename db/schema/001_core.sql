-- CORE-T02 — Schema lõi: User, Wallet, Ledger, Session
-- Xu ảo. Không có bảng nạp, rút, hay thanh toán tiền thật.
-- Áp dụng: psql -v ON_ERROR_STOP=1 -f db/schema/001_core.sql
-- Chi tiết: docs/erd.md

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

-- ---------------------------------------------------------------------------
-- Enum
-- ---------------------------------------------------------------------------

CREATE TYPE user_status AS ENUM ('active', 'locked', 'banned');
CREATE TYPE ledger_account_type AS ENUM (
  'AVAILABLE',
  'LOCKED',
  'FEE',
  'JACKPOT',
  'ISSUANCE',
  'HOUSE'
);
CREATE TYPE ledger_side AS ENUM ('debit', 'credit');
CREATE TYPE ledger_operation AS ENUM (
  'GRANT',
  'LOCK',
  'REFUND',
  'SETTLE_LOSS',
  'SETTLE_WIN',
  'FEE',
  'JACKPOT_CONTRIBUTE',
  'JACKPOT_PAYOUT',
  'PVP_TRANSFER',
  'ADMIN_ADJUST'
);
CREATE TYPE hand_status AS ENUM ('open', 'settled', 'voided');

-- ---------------------------------------------------------------------------
-- User
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username citext NOT NULL,
  email citext,
  phone varchar(20),
  display_name varchar(64) NOT NULL,
  avatar_url text,
  status user_status NOT NULL DEFAULT 'active',
  two_factor_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_username_format CHECK (username ~ '^[a-z0-9_]{3,32}$'),
  CONSTRAINT users_email_or_phone CHECK (email IS NOT NULL OR phone IS NOT NULL OR username IS NOT NULL),
  CONSTRAINT users_username_unique UNIQUE (username),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_phone_unique UNIQUE (phone)
);

CREATE TABLE user_credentials (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  password_algo varchar(16) NOT NULL DEFAULT 'argon2id',
  password_updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_credentials_algo CHECK (password_algo IN ('argon2id', 'bcrypt'))
);

CREATE TABLE user_oauth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider varchar(32) NOT NULL,
  provider_subject varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_oauth_provider_subject UNIQUE (provider, provider_subject)
);

CREATE INDEX user_oauth_identities_user_id_idx ON user_oauth_identities (user_id);

CREATE TABLE user_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  fingerprint_hash char(64) NOT NULL,
  trusted boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_devices_user_fingerprint UNIQUE (user_id, fingerprint_hash)
);

CREATE INDEX user_devices_user_id_idx ON user_devices (user_id);

CREATE TABLE login_history (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  device_id uuid REFERENCES user_devices (id) ON DELETE SET NULL,
  ip inet,
  user_agent text,
  success boolean NOT NULL,
  failure_reason varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE INDEX login_history_user_created_idx ON login_history (user_id, created_at DESC);
CREATE INDEX login_history_ip_created_idx ON login_history (ip, created_at DESC);

-- ---------------------------------------------------------------------------
-- Session
-- Redis giữ session nóng và single-session. PostgreSQL là bản bền để thu hồi.
-- ---------------------------------------------------------------------------

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  device_id uuid REFERENCES user_devices (id) ON DELETE SET NULL,
  refresh_token_hash char(64) NOT NULL,
  ip inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by_session_id uuid REFERENCES sessions (id) ON DELETE SET NULL,
  CONSTRAINT sessions_refresh_token_hash_unique UNIQUE (refresh_token_hash),
  CONSTRAINT sessions_expires_after_create CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX sessions_one_active_per_user_idx
  ON sessions (user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at) WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- Wallet snapshot
-- Số dư đúng nằm ở sổ cái. Wallet là cache đọc, cập nhật cùng transaction với bút toán.
-- ---------------------------------------------------------------------------

CREATE TABLE wallets (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  available_balance bigint NOT NULL DEFAULT 0,
  locked_balance bigint NOT NULL DEFAULT 0,
  version bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wallets_available_non_negative CHECK (available_balance >= 0),
  CONSTRAINT wallets_locked_non_negative CHECK (locked_balance >= 0)
);

-- ---------------------------------------------------------------------------
-- Ledger accounts
-- ---------------------------------------------------------------------------

CREATE TABLE ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_type ledger_account_type NOT NULL,
  owner_user_id uuid REFERENCES users (id) ON DELETE RESTRICT,
  pool_code varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_accounts_owner_shape CHECK (
    (
      account_type IN ('AVAILABLE', 'LOCKED')
      AND owner_user_id IS NOT NULL
      AND pool_code IS NULL
    )
    OR (
      account_type IN ('FEE', 'ISSUANCE', 'HOUSE')
      AND owner_user_id IS NULL
      AND pool_code IS NULL
    )
    OR (
      account_type = 'JACKPOT'
      AND owner_user_id IS NULL
      AND pool_code IS NOT NULL
    )
  )
);

CREATE UNIQUE INDEX ledger_accounts_player_type_uidx
  ON ledger_accounts (owner_user_id, account_type)
  WHERE owner_user_id IS NOT NULL;

CREATE UNIQUE INDEX ledger_accounts_system_type_uidx
  ON ledger_accounts (account_type)
  WHERE owner_user_id IS NULL AND pool_code IS NULL;

CREATE UNIQUE INDEX ledger_accounts_jackpot_pool_uidx
  ON ledger_accounts (pool_code)
  WHERE account_type = 'JACKPOT';

-- Tài khoản hệ thống. Pool Jackpot theo game tạo khi cấu hình game.
INSERT INTO ledger_accounts (account_type) VALUES
  ('FEE'),
  ('ISSUANCE'),
  ('HOUSE');

-- ---------------------------------------------------------------------------
-- Ledger journals + entries (partition theo tháng)
-- Idempotency nằm ở bảng không partition, vì UNIQUE toàn cục không gắn được
-- vào bảng partition nếu không gồm khóa partition.
-- ---------------------------------------------------------------------------

CREATE TABLE ledger_journals (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  operation ledger_operation NOT NULL,
  business_ref varchar(128) NOT NULL,
  payload_hash char(64) NOT NULL,
  actor varchar(64) NOT NULL,
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE INDEX ledger_journals_business_ref_idx ON ledger_journals (business_ref, created_at DESC);
CREATE INDEX ledger_journals_operation_created_idx ON ledger_journals (operation, created_at DESC);

CREATE TABLE ledger_entries (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL,
  journal_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES ledger_accounts (id) ON DELETE RESTRICT,
  side ledger_side NOT NULL,
  amount bigint NOT NULL,
  PRIMARY KEY (id, created_at),
  CONSTRAINT ledger_entries_amount_positive CHECK (amount > 0),
  CONSTRAINT ledger_entries_journal_fk
    FOREIGN KEY (journal_id, created_at)
    REFERENCES ledger_journals (id, created_at)
    ON DELETE RESTRICT
) PARTITION BY RANGE (created_at);

CREATE INDEX ledger_entries_account_created_idx ON ledger_entries (account_id, created_at DESC);
CREATE INDEX ledger_entries_journal_idx ON ledger_entries (journal_id, created_at);

CREATE TABLE ledger_idempotency (
  idempotency_key varchar(128) PRIMARY KEY,
  payload_hash char(64) NOT NULL,
  journal_id uuid NOT NULL,
  journal_created_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_idempotency_journal_fk
    FOREIGN KEY (journal_id, journal_created_at)
    REFERENCES ledger_journals (id, created_at)
    ON DELETE RESTRICT
);

CREATE INDEX ledger_idempotency_created_idx ON ledger_idempotency (created_at DESC);

-- ---------------------------------------------------------------------------
-- Hand history (partition theo tháng)
-- ---------------------------------------------------------------------------

CREATE TABLE game_hands (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  game_code varchar(32) NOT NULL,
  table_id varchar(64),
  round_no bigint,
  status hand_status NOT NULL DEFAULT 'open',
  started_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  result jsonb,
  fairness jsonb,
  PRIMARY KEY (id, created_at),
  CONSTRAINT game_hands_game_code CHECK (
    game_code IN (
      'tai-xiu',
      'slot',
      'baccarat',
      'poker',
      'tien-len',
      'ba-cay',
      'xoc-dia',
      'lo-de',
      'bau-cua'
    )
  )
) PARTITION BY RANGE (created_at);

CREATE INDEX game_hands_game_created_idx ON game_hands (game_code, created_at DESC);
CREATE INDEX game_hands_table_created_idx ON game_hands (table_id, created_at DESC);

CREATE TABLE hand_history (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  hand_id uuid NOT NULL,
  hand_created_at timestamptz NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  game_code varchar(32) NOT NULL,
  bet_payload jsonb NOT NULL,
  stake_amount bigint NOT NULL,
  payout_amount bigint NOT NULL DEFAULT 0,
  ledger_journal_id uuid,
  ledger_journal_created_at timestamptz,
  PRIMARY KEY (id, created_at),
  CONSTRAINT hand_history_stake_non_negative CHECK (stake_amount >= 0),
  CONSTRAINT hand_history_payout_non_negative CHECK (payout_amount >= 0),
  CONSTRAINT hand_history_hand_fk
    FOREIGN KEY (hand_id, hand_created_at)
    REFERENCES game_hands (id, created_at)
    ON DELETE RESTRICT,
  CONSTRAINT hand_history_journal_fk
    FOREIGN KEY (ledger_journal_id, ledger_journal_created_at)
    REFERENCES ledger_journals (id, created_at)
    ON DELETE RESTRICT,
  CONSTRAINT hand_history_journal_pair CHECK (
    (ledger_journal_id IS NULL AND ledger_journal_created_at IS NULL)
    OR (ledger_journal_id IS NOT NULL AND ledger_journal_created_at IS NOT NULL)
  )
) PARTITION BY RANGE (created_at);

CREATE INDEX hand_history_user_created_idx ON hand_history (user_id, created_at DESC);
CREATE INDEX hand_history_hand_idx ON hand_history (hand_id, hand_created_at);
CREATE INDEX hand_history_game_created_idx ON hand_history (game_code, created_at DESC);

-- ---------------------------------------------------------------------------
-- Partition helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION casino.ensure_month_partition(
  parent_table regclass,
  month_start date
) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  partition_name text;
  range_start date := date_trunc('month', month_start)::date;
  range_end date := (date_trunc('month', month_start) + interval '1 month')::date;
BEGIN
  partition_name := format(
    '%s_%s',
    parent_table::text,
    to_char(range_start, 'YYYY_MM')
  );
  partition_name := replace(partition_name, '.', '_');

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF %s FOR VALUES FROM (%L) TO (%L)',
    partition_name,
    parent_table,
    range_start,
    range_end
  );
END;
$$;

CREATE OR REPLACE FUNCTION casino.ensure_core_partitions(from_month date, month_count integer)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  i integer;
  month_start date;
BEGIN
  FOR i IN 0 .. month_count - 1 LOOP
    month_start := (date_trunc('month', from_month) + (i || ' months')::interval)::date;
    PERFORM casino.ensure_month_partition('casino.login_history', month_start);
    PERFORM casino.ensure_month_partition('casino.ledger_journals', month_start);
    PERFORM casino.ensure_month_partition('casino.ledger_entries', month_start);
    PERFORM casino.ensure_month_partition('casino.game_hands', month_start);
    PERFORM casino.ensure_month_partition('casino.hand_history', month_start);
  END LOOP;
END;
$$;

-- Partition DEFAULT bắt dòng lệch tháng. Job vận hành tạo partition tháng tới.
CREATE TABLE login_history_default PARTITION OF login_history DEFAULT;
CREATE TABLE ledger_journals_default PARTITION OF ledger_journals DEFAULT;
CREATE TABLE ledger_entries_default PARTITION OF ledger_entries DEFAULT;
CREATE TABLE game_hands_default PARTITION OF game_hands DEFAULT;
CREATE TABLE hand_history_default PARTITION OF hand_history DEFAULT;

SELECT casino.ensure_core_partitions(date '2026-12-01', 6);

COMMIT;
