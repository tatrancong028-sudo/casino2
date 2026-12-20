import { createClient, type RedisClientType } from "redis";
import {
  GAME_CODES,
  GAME_CONFIG_RELOAD_CHANNEL,
  defaultGameRuntimeConfig,
  gameConfigRedisKey,
  type GameCode,
  type GameConfigReloadMessage,
  type GameRuntimeConfig
} from "@casino/shared";

/**
 * In-process cache of published game config.
 * Reloads from Redis on pub/sub without restarting the worker process.
 */
export class GameConfigHotReload {
  readonly #configs = new Map<GameCode, GameRuntimeConfig>();
  #client: RedisClientType | null = null;
  #subscriber: RedisClientType | null = null;
  #started = false;

  constructor() {
    for (const code of GAME_CODES) {
      this.#configs.set(code, defaultGameRuntimeConfig(code));
    }
  }

  get(gameCode: GameCode): GameRuntimeConfig {
    return this.#configs.get(gameCode) ?? defaultGameRuntimeConfig(gameCode);
  }

  snapshot(): Record<GameCode, GameRuntimeConfig> {
    return Object.fromEntries(
      GAME_CODES.map((code) => [code, this.get(code)])
    ) as Record<GameCode, GameRuntimeConfig>;
  }

  async start(redisUrl: string): Promise<void> {
    if (this.#started) return;
    const client = createClient({ url: redisUrl }) as RedisClientType;
    const subscriber = client.duplicate() as RedisClientType;
    client.on("error", () => undefined);
    subscriber.on("error", () => undefined);
    await client.connect();
    await subscriber.connect();
    this.#client = client;
    this.#subscriber = subscriber;
    for (const code of GAME_CODES) {
      await this.#load(code);
    }
    await subscriber.subscribe(GAME_CONFIG_RELOAD_CHANNEL, (message) => {
      void this.#onReload(message);
    });
    this.#started = true;
  }

  async stop(): Promise<void> {
    this.#started = false;
    if (this.#subscriber) {
      await this.#subscriber.quit();
      this.#subscriber = null;
    }
    if (this.#client) {
      await this.#client.quit();
      this.#client = null;
    }
  }

  async #onReload(message: string): Promise<void> {
    try {
      const parsed = JSON.parse(message) as GameConfigReloadMessage;
      if (!(GAME_CODES as readonly string[]).includes(parsed.gameCode)) return;
      await this.#load(parsed.gameCode as GameCode);
    } catch {
      // Ignore malformed reload messages; the next valid publish replaces cache.
    }
  }

  async #load(gameCode: GameCode): Promise<void> {
    if (!this.#client) return;
    const raw = await this.#client.get(gameConfigRedisKey(gameCode));
    if (!raw) {
      this.#configs.set(gameCode, defaultGameRuntimeConfig(gameCode));
      return;
    }
    this.#configs.set(gameCode, JSON.parse(raw) as GameRuntimeConfig);
  }
}

export const gameConfigHotReload = new GameConfigHotReload();
