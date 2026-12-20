import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "redis";
import {
  GAME_CONFIG_RELOAD_CHANNEL,
  gameConfigRedisKey,
  type GameRuntimeConfig
} from "@casino/shared";
import { GameConfigHotReload } from "../src/game-config.ts";

const redisUrl = process.env.REDIS_URL;

test("game worker hot-reloads published config from Redis without restart", async (t) => {
  if (!redisUrl) {
    t.skip("REDIS_URL is required for game config hot-reload");
    return;
  }

  const redis = createClient({ url: redisUrl });
  await redis.connect();
  const worker = new GameConfigHotReload();
  const key = gameConfigRedisKey("slot");
  const previous = await redis.get(key);

  try {
    await worker.start(redisUrl);
    assert.equal(worker.get("slot").version, 1);

    const published: GameRuntimeConfig = {
      gameCode: "slot",
      version: 9,
      enabled: false,
      maintenance: true,
      limits: { minStakeXu: 2, maxStakeXu: 9_000 },
      fees: { feeBps: 50 },
      payouts: { rewardBps: 18_000 },
      unit: "xu",
      publishedAt: new Date().toISOString()
    };
    await redis.set(key, JSON.stringify(published));
    await redis.publish(
      GAME_CONFIG_RELOAD_CHANNEL,
      JSON.stringify({ gameCode: "slot", version: 9 })
    );

    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && worker.get("slot").version !== 9) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(worker.get("slot").version, 9);
    assert.equal(worker.get("slot").enabled, false);
    assert.equal(worker.get("slot").maintenance, true);
    assert.equal(worker.get("slot").limits.maxStakeXu, 9_000);
    assert.equal(worker.get("slot").payouts.rewardBps, 18_000);
  } finally {
    await worker.stop();
    if (previous) await redis.set(key, previous);
    else await redis.del(key);
    await redis.quit();
  }
});
