-- LD-T04 — Bảng kết quả Lô Đề: quay nhanh CSPRNG và KQXS 3 miền chờ duyệt.
-- Phụ thuộc 003_lotto_periods.sql. Luật: docs/games/lo-de.md
-- Áp dụng sau 003: psql -v ON_ERROR_STOP=1 -f db/schema/004_lotto_results.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

CREATE TYPE lotto_prize_structure AS ENUM (
  'NORTH_27',
  'SOUTH_18'
);

CREATE TYPE lotto_result_source AS ENUM (
  'csprng',
  'admin_enter',
  'admin_sync'
);

CREATE TYPE lotto_approval_status AS ENUM (
  'pending',
  'approved'
);

CREATE TABLE lotto_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product lotto_product NOT NULL,
  period_key varchar(64) NOT NULL,
  station varchar(16) NOT NULL,
  structure lotto_prize_structure NOT NULL,
  prizes jsonb NOT NULL,
  source lotto_result_source NOT NULL,
  approval_status lotto_approval_status NOT NULL DEFAULT 'pending',
  source_ref varchar(128),
  entered_by uuid REFERENCES users (id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  CONSTRAINT lotto_results_board UNIQUE (product, period_key, station),
  CONSTRAINT lotto_results_fast_csprng CHECK (
    product NOT IN ('FAST_1M', 'FAST_5M')
    OR (source = 'csprng' AND structure = 'NORTH_27' AND station = 'FAST')
  ),
  CONSTRAINT lotto_results_approved_ts CHECK (
    (approval_status = 'pending' AND approved_at IS NULL)
    OR (approval_status = 'approved' AND approved_at IS NOT NULL)
  )
);

CREATE INDEX lotto_results_period_idx
  ON lotto_results (product, period_key, approval_status);

COMMIT;
