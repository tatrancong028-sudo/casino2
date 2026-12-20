-- LD-T05 — Vé Lô Đề: dòng cược, lock sổ cái, trần điểm.
-- Phụ thuộc 001_core.sql và 003_lotto_periods.sql.
-- Luật: docs/games/lo-de.md
-- Áp dụng sau 003: psql -v ON_ERROR_STOP=1 -f db/schema/004_lotto_tickets.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

ALTER TYPE lotto_ticket_status ADD VALUE IF NOT EXISTS 'pending';
ALTER TYPE lotto_ticket_status ADD VALUE IF NOT EXISTS 'rejected';

COMMIT;

BEGIN;

SET search_path TO casino, public;

CREATE TYPE lotto_bet_type AS ENUM (
  'BAO_LO_2',
  'BAO_LO_3',
  'DE_DAU',
  'DE_DUOI',
  'BA_CANG',
  'XIEN_2',
  'XIEN_3',
  'XIEN_4',
  'LO_TRUOT_4'
);

ALTER TABLE lotto_tickets
  ADD COLUMN IF NOT EXISTS station varchar(16) NOT NULL DEFAULT 'MB',
  ADD COLUMN IF NOT EXISTS ticket_seq integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS stake_amount bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key varchar(128),
  ADD COLUMN IF NOT EXISTS lock_journal_id uuid,
  ADD COLUMN IF NOT EXISTS lock_journal_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_journal_id uuid,
  ADD COLUMN IF NOT EXISTS refund_journal_created_at timestamptz;

ALTER TABLE lotto_tickets
  DROP CONSTRAINT IF EXISTS lotto_tickets_stake_non_negative;
ALTER TABLE lotto_tickets
  ADD CONSTRAINT lotto_tickets_stake_non_negative CHECK (stake_amount >= 0);

ALTER TABLE lotto_tickets
  DROP CONSTRAINT IF EXISTS lotto_tickets_seq_positive;
ALTER TABLE lotto_tickets
  ADD CONSTRAINT lotto_tickets_seq_positive CHECK (ticket_seq > 0);

ALTER TABLE lotto_tickets
  DROP CONSTRAINT IF EXISTS lotto_tickets_lock_journal_pair;
ALTER TABLE lotto_tickets
  ADD CONSTRAINT lotto_tickets_lock_journal_pair CHECK (
    (lock_journal_id IS NULL AND lock_journal_created_at IS NULL)
    OR (lock_journal_id IS NOT NULL AND lock_journal_created_at IS NOT NULL)
  );

ALTER TABLE lotto_tickets
  DROP CONSTRAINT IF EXISTS lotto_tickets_refund_journal_pair;
ALTER TABLE lotto_tickets
  ADD CONSTRAINT lotto_tickets_refund_journal_pair CHECK (
    (refund_journal_id IS NULL AND refund_journal_created_at IS NULL)
    OR (refund_journal_id IS NOT NULL AND refund_journal_created_at IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS lotto_tickets_user_idempotency_uidx
  ON lotto_tickets (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS lotto_tickets_period_user_seq_uidx
  ON lotto_tickets (period_id, user_id, ticket_seq);

CREATE TABLE IF NOT EXISTS lotto_ticket_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES lotto_tickets (id) ON DELETE RESTRICT,
  line_no integer NOT NULL,
  bet_type lotto_bet_type NOT NULL,
  numbers text[] NOT NULL,
  points integer NOT NULL,
  unit_price bigint NOT NULL,
  stake_amount bigint NOT NULL,
  CONSTRAINT lotto_ticket_lines_line_no CHECK (line_no > 0),
  CONSTRAINT lotto_ticket_lines_points CHECK (points > 0),
  CONSTRAINT lotto_ticket_lines_unit_price CHECK (unit_price > 0),
  CONSTRAINT lotto_ticket_lines_stake CHECK (stake_amount > 0),
  CONSTRAINT lotto_ticket_lines_numbers CHECK (cardinality(numbers) > 0),
  CONSTRAINT lotto_ticket_lines_ticket_line UNIQUE (ticket_id, line_no)
);

CREATE TABLE IF NOT EXISTS lotto_user_exposure (
  period_id uuid NOT NULL REFERENCES lotto_periods (id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  bet_type lotto_bet_type NOT NULL,
  number_key varchar(32) NOT NULL,
  points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (period_id, user_id, bet_type, number_key),
  CONSTRAINT lotto_user_exposure_points CHECK (points >= 0)
);

CREATE TABLE IF NOT EXISTS lotto_user_period_points (
  period_id uuid NOT NULL REFERENCES lotto_periods (id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  bet_type lotto_bet_type NOT NULL,
  points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (period_id, user_id, bet_type),
  CONSTRAINT lotto_user_period_points_points CHECK (points >= 0)
);

CREATE TABLE IF NOT EXISTS lotto_global_exposure (
  period_id uuid NOT NULL REFERENCES lotto_periods (id) ON DELETE RESTRICT,
  station varchar(16) NOT NULL,
  bet_type lotto_bet_type NOT NULL,
  number_key varchar(32) NOT NULL,
  points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (period_id, station, bet_type, number_key),
  CONSTRAINT lotto_global_exposure_points CHECK (points >= 0)
);

CREATE INDEX IF NOT EXISTS lotto_ticket_lines_ticket_idx
  ON lotto_ticket_lines (ticket_id, line_no);

COMMIT;
