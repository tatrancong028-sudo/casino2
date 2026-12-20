import type { DbPool } from "@casino/shared";
import { runReconciliation, type ReconReport } from "./recon.js";

export type ReconJobHandle = {
  stop: () => void;
  lastReport: () => ReconReport | null;
};

export function reconIntervalMs(): number {
  const raw = process.env.LEDGER_RECON_INTERVAL_MS;
  if (raw === undefined || raw === "") return 60_000;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 60_000;
  return value;
}

export function startReconJob(
  pool: DbPool,
  intervalMs = reconIntervalMs()
): ReconJobHandle {
  let last: ReconReport | null = null;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let running = false;

  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      last = await runReconciliation(pool);
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          alert: "ledger.recon.failed",
          message: error instanceof Error ? error.message : "recon failed"
        })
      );
    } finally {
      running = false;
    }
  };

  if (intervalMs > 0) {
    void tick();
    timer = setInterval(() => {
      void tick();
    }, intervalMs);
    timer.unref?.();
  }

  return {
    stop: () => {
      stopped = true;
      if (timer) clearInterval(timer);
    },
    lastReport: () => last
  };
}
