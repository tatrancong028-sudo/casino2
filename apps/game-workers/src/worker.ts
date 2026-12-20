import { createPool, type DbPool } from "@casino/shared";
import {
  createRoomManager,
  type RoomManager,
  type RoomManagerOptions
} from "./rooms.js";

export const DEFAULT_SWEEP_INTERVAL_MS = 5_000;

export type PvpWorkerOptions = Omit<RoomManagerOptions, "pool"> & {
  pool?: DbPool;
  sweepIntervalMs?: number;
};

export type PvpWorker = {
  rooms: RoomManager;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  isRunning: () => boolean;
  sweepIntervalMs: number;
};

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function createPvpWorker(options: PvpWorkerOptions = {}): PvpWorker {
  const ownsPool = options.pool === undefined;
  const pool: DbPool = options.pool ?? createPool();
  const rooms = createRoomManager({ ...options, pool });
  const sweepIntervalMs =
    options.sweepIntervalMs ?? envMs("PVP_SWEEP_INTERVAL_MS", DEFAULT_SWEEP_INTERVAL_MS);

  let timer: NodeJS.Timeout | undefined;
  let sweeping = false;
  let started = false;

  async function sweepOnce(): Promise<void> {
    if (sweeping) return;
    sweeping = true;
    try {
      await rooms.sweepZombies();
    } catch (error) {
      console.error("pvp zombie sweep failed", error);
    } finally {
      sweeping = false;
    }
  }

  async function start(): Promise<void> {
    if (started) return;
    started = true;
    await rooms.listRooms();
    timer = setInterval(() => {
      void sweepOnce();
    }, sweepIntervalMs);
  }

  async function stop(): Promise<void> {
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
    started = false;
    await rooms.close();
    if (ownsPool) await pool.end();
  }

  return {
    rooms,
    start,
    stop,
    isRunning: () => started,
    sweepIntervalMs
  };
}
