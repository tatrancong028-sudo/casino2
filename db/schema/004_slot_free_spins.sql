-- SL-T04 — State Free Spins và Bonus để resume khi user thoát giữa chuỗi.
-- Phụ thuộc 001_core.sql. Luật: docs/games/slot.md
-- Áp dụng sau 001: psql -v ON_ERROR_STOP=1 -f db/schema/004_slot_free_spins.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

CREATE TABLE slot_feature_state (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE RESTRICT,
  hand_id uuid NOT NULL,
  total_bet bigint NOT NULL,
  remaining_free_spins integer NOT NULL,
  played_free_spins integer NOT NULL,
  unpaid_win bigint NOT NULL DEFAULT 0,
  multiplier integer NOT NULL,
  free_spin_cap integer NOT NULL,
  pending_bonus jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT slot_feature_total_bet_positive CHECK (total_bet > 0),
  CONSTRAINT slot_feature_remaining_nonneg CHECK (remaining_free_spins >= 0),
  CONSTRAINT slot_feature_played_nonneg CHECK (played_free_spins >= 0),
  CONSTRAINT slot_feature_played_cap CHECK (played_free_spins <= free_spin_cap),
  CONSTRAINT slot_feature_unpaid_nonneg CHECK (unpaid_win >= 0),
  CONSTRAINT slot_feature_multiplier_positive CHECK (multiplier >= 1),
  CONSTRAINT slot_feature_still_open CHECK (
    remaining_free_spins > 0
    OR pending_bonus IS NOT NULL
  )
);

COMMIT;
