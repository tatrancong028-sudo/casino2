-- CORE-T45 — Cấu hình game động, phiên bản, hạn mức xu ảo.
-- Phụ thuộc 001_core.sql và 002_admin_rbac.sql.
-- Áp dụng sau 003: psql -v ON_ERROR_STOP=1 -f db/schema/004_game_config.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

CREATE TABLE game_configs (
  game_code varchar(32) PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  maintenance boolean NOT NULL DEFAULT false,
  min_stake_xu bigint NOT NULL DEFAULT 1,
  max_stake_xu bigint NOT NULL DEFAULT 100000,
  fee_bps integer NOT NULL DEFAULT 0,
  published_version integer,
  pending_version integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT game_configs_game_code CHECK (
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
  ),
  CONSTRAINT game_configs_min_stake CHECK (min_stake_xu > 0),
  CONSTRAINT game_configs_max_stake CHECK (max_stake_xu >= min_stake_xu),
  CONSTRAINT game_configs_fee_bps CHECK (fee_bps >= 0 AND fee_bps <= 10000)
);

CREATE TABLE game_config_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_code varchar(32) NOT NULL REFERENCES game_configs (game_code) ON DELETE RESTRICT,
  version integer NOT NULL,
  enabled boolean NOT NULL,
  maintenance boolean NOT NULL,
  min_stake_xu bigint NOT NULL,
  max_stake_xu bigint NOT NULL,
  fee_bps integer NOT NULL,
  status varchar(16) NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CONSTRAINT game_config_versions_unique UNIQUE (game_code, version),
  CONSTRAINT game_config_versions_status CHECK (
    status IN ('pending', 'published', 'rolled_back', 'superseded')
  ),
  CONSTRAINT game_config_versions_min_stake CHECK (min_stake_xu > 0),
  CONSTRAINT game_config_versions_max_stake CHECK (max_stake_xu >= min_stake_xu),
  CONSTRAINT game_config_versions_fee_bps CHECK (fee_bps >= 0 AND fee_bps <= 10000)
);

CREATE INDEX game_config_versions_game_created_idx
  ON game_config_versions (game_code, version DESC);

INSERT INTO game_configs (
  game_code, enabled, maintenance, min_stake_xu, max_stake_xu, fee_bps, published_version
)
VALUES
  ('tai-xiu', true, false, 1, 100000, 0, 1),
  ('slot', true, false, 1, 100000, 0, 1),
  ('baccarat', true, false, 1, 100000, 0, 1),
  ('poker', true, false, 1, 100000, 0, 1),
  ('tien-len', true, false, 1, 100000, 0, 1),
  ('ba-cay', true, false, 1, 100000, 0, 1),
  ('xoc-dia', true, false, 1, 100000, 0, 1),
  ('lo-de', true, false, 1, 100000, 0, 1),
  ('bau-cua', true, false, 1, 100000, 0, 1);

INSERT INTO game_config_versions (
  game_code, version, enabled, maintenance, min_stake_xu, max_stake_xu, fee_bps,
  status, published_at
)
SELECT game_code, 1, enabled, maintenance, min_stake_xu, max_stake_xu, fee_bps,
       'published', now()
  FROM game_configs;

COMMIT;
