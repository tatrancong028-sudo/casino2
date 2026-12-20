-- LD-T03 — Kỳ quay Lô Đề và vé tối thiểu để khóa cut-off.
-- Phụ thuộc 001_core.sql. Luật giờ: docs/games/lo-de.md
-- Áp dụng sau 001: psql -v ON_ERROR_STOP=1 -f db/schema/003_lotto_periods.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

CREATE TYPE lotto_product AS ENUM (
  'SOUTH',
  'CENTRAL',
  'NORTH',
  'FAST_1M',
  'FAST_5M'
);

CREATE TYPE lotto_period_status AS ENUM (
  'OPEN',
  'CUTOFF',
  'RESULTED',
  'SETTLING',
  'SETTLED',
  'VOID'
);

CREATE TYPE lotto_ticket_status AS ENUM (
  'accepted',
  'cancelled'
);

CREATE TABLE lotto_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product lotto_product NOT NULL,
  period_key varchar(64) NOT NULL,
  status lotto_period_status NOT NULL DEFAULT 'OPEN',
  opens_at timestamptz NOT NULL,
  cutoff_at timestamptz NOT NULL,
  draw_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lotto_periods_product_key UNIQUE (product, period_key),
  CONSTRAINT lotto_periods_cutoff_before_draw CHECK (cutoff_at < draw_at),
  CONSTRAINT lotto_periods_open_before_cutoff CHECK (opens_at <= cutoff_at)
);

CREATE INDEX lotto_periods_status_cutoff_idx
  ON lotto_periods (status, cutoff_at);
CREATE INDEX lotto_periods_product_draw_idx
  ON lotto_periods (product, draw_at DESC);

CREATE TABLE lotto_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES lotto_periods (id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status lotto_ticket_status NOT NULL DEFAULT 'accepted',
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);

CREATE INDEX lotto_tickets_period_idx ON lotto_tickets (period_id, created_at DESC);
CREATE INDEX lotto_tickets_user_idx ON lotto_tickets (user_id, created_at DESC);

COMMIT;
