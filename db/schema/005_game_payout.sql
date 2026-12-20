-- CORE-T49 — Tỷ lệ thưởng từng game, đơn vị xu ảo.
-- Phụ thuộc 004_game_config.sql.
-- Áp dụng sau 004: psql -v ON_ERROR_STOP=1 -f db/schema/005_game_payout.sql
-- 10000 bps = thưởng 1:1 (lãi bằng tiền cược). Không có tiền thật.

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

ALTER TABLE game_configs
  ADD COLUMN IF NOT EXISTS reward_bps integer NOT NULL DEFAULT 10000;

ALTER TABLE game_configs
  DROP CONSTRAINT IF EXISTS game_configs_reward_bps;
ALTER TABLE game_configs
  ADD CONSTRAINT game_configs_reward_bps CHECK (reward_bps >= 0 AND reward_bps <= 1000000);

ALTER TABLE game_config_versions
  ADD COLUMN IF NOT EXISTS reward_bps integer NOT NULL DEFAULT 10000;

ALTER TABLE game_config_versions
  DROP CONSTRAINT IF EXISTS game_config_versions_reward_bps;
ALTER TABLE game_config_versions
  ADD CONSTRAINT game_config_versions_reward_bps CHECK (reward_bps >= 0 AND reward_bps <= 1000000);

UPDATE game_configs SET reward_bps = 10000 WHERE reward_bps IS NULL;
UPDATE game_config_versions SET reward_bps = 10000 WHERE reward_bps IS NULL;

COMMIT;
