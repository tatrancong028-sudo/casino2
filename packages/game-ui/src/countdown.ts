export type CountdownSnapshot = {
  remainingMs: number;
  remainingSec: number;
  expired: boolean;
  urgent: boolean;
  source: "local" | "sdk";
};

export type CountdownOptions = {
  durationMs?: number;
  urgentMs?: number;
  now?: () => number;
  onTick?: (snapshot: CountdownSnapshot) => void;
  onExpire?: (snapshot: CountdownSnapshot) => void;
};

export class Countdown {
  private readonly urgentMs: number;
  private readonly now: () => number;
  private readonly onTick?: (snapshot: CountdownSnapshot) => void;
  private readonly onExpire?: (snapshot: CountdownSnapshot) => void;
  private deadlineServerMs = 0;
  private serverOffsetMs = 0;
  private source: "local" | "sdk" = "local";
  private running = false;
  private expiredNotified = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(options: CountdownOptions = {}) {
    this.urgentMs = options.urgentMs ?? 5_000;
    this.now = options.now ?? Date.now;
    this.onTick = options.onTick;
    this.onExpire = options.onExpire;
    if (options.durationMs !== undefined) this.start(options.durationMs);
  }

  get snapshot(): CountdownSnapshot {
    const remainingMs = Math.max(0, this.deadlineServerMs - this.serverNow());
    const remainingSec = Math.ceil(remainingMs / 1000);
    return {
      remainingMs,
      remainingSec,
      expired: remainingMs <= 0,
      urgent: remainingMs > 0 && remainingMs <= this.urgentMs,
      source: this.source
    };
  }

  start(durationMs: number, source: "local" | "sdk" = "local"): CountdownSnapshot {
    this.source = source;
    this.deadlineServerMs = this.serverNow() + Math.max(0, durationMs);
    this.expiredNotified = false;
    this.running = true;
    this.ensureTicker();
    return this.emitTick();
  }

  syncDeadline(deadlineServerMs: number, source: "local" | "sdk" = "sdk"): CountdownSnapshot {
    this.source = source;
    this.deadlineServerMs = deadlineServerMs;
    this.expiredNotified = false;
    this.running = true;
    this.ensureTicker();
    return this.emitTick();
  }

  syncRemaining(remainingMs: number, source: "local" | "sdk" = "sdk"): CountdownSnapshot {
    return this.start(remainingMs, source);
  }

  setServerTime(serverTime: number): void {
    if (!Number.isFinite(serverTime)) return;
    this.serverOffsetMs = this.now() - serverTime;
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  tick(): CountdownSnapshot {
    return this.emitTick();
  }

  private serverNow(): number {
    return this.now() - this.serverOffsetMs;
  }

  private ensureTicker(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.emitTick();
    }, 200);
  }

  private emitTick(): CountdownSnapshot {
    const snapshot = this.snapshot;
    this.onTick?.(snapshot);
    if (this.running && snapshot.expired && !this.expiredNotified) {
      this.expiredNotified = true;
      this.onExpire?.(snapshot);
    }
    return snapshot;
  }
}

export type SdkBusMessage = {
  event: string;
  payload: unknown;
  envelope?: { server_time?: number };
};

export type CountdownSdk = {
  on: (event: string, handler: (message: SdkBusMessage) => void) => () => void;
  serverTime?: number;
};

const REMAINING_MS_KEYS = ["remaining_ms", "remainingMs", "betting_remaining_ms", "countdown_ms"] as const;
const REMAINING_SEC_KEYS = ["remaining_sec", "remainingSec"] as const;
const DEADLINE_KEYS = ["ends_at", "endsAt", "deadline", "betting_ends_at", "bettingEndsAt"] as const;

export function readCountdownFromPayload(payload: unknown): { remainingMs?: number; deadline?: number } | undefined {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const record = payload as Record<string, unknown>;

  for (const key of REMAINING_MS_KEYS) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return { remainingMs: value };
  }
  for (const key of REMAINING_SEC_KEYS) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return { remainingMs: value * 1000 };
  }
  for (const key of DEADLINE_KEYS) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return { deadline: value };
  }
  return undefined;
}

export function bindCountdownToSdk(
  countdown: Countdown,
  sdk: CountdownSdk,
  options: { events?: readonly string[] } = {}
): () => void {
  if (typeof sdk.serverTime === "number") countdown.setServerTime(sdk.serverTime);

  const apply = (message: SdkBusMessage): void => {
    const heartbeatTime =
      message.event === "heartbeat" &&
      message.payload !== null &&
      typeof message.payload === "object" &&
      typeof (message.payload as { serverTime?: unknown }).serverTime === "number"
        ? (message.payload as { serverTime: number }).serverTime
        : undefined;
    const serverTime =
      message.envelope && typeof message.envelope.server_time === "number"
        ? message.envelope.server_time
        : (heartbeatTime ?? sdk.serverTime);
    if (typeof serverTime === "number") countdown.setServerTime(serverTime);

    const parsed = readCountdownFromPayload(message.payload);
    if (!parsed) return;
    if (parsed.deadline !== undefined) countdown.syncDeadline(parsed.deadline, "sdk");
    else if (parsed.remainingMs !== undefined) countdown.syncRemaining(parsed.remainingMs, "sdk");
  };

  const unsubscribers = [sdk.on("*", apply)];
  for (const event of options.events ?? []) {
    unsubscribers.push(sdk.on(event, apply));
  }
  return () => {
    for (const off of unsubscribers) off();
  };
}

export type CountdownViewHandle = {
  readonly element: HTMLElement;
  render(snapshot: CountdownSnapshot): void;
  destroy(): void;
};

export function mountCountdown(host: HTMLElement, label = "Đếm ngược"): CountdownViewHandle {
  const root = document.createElement("div");
  root.className = "gui-timer";
  root.setAttribute("role", "timer");
  root.innerHTML = `<span class="gui-timer__label">${label}</span><strong class="gui-timer__value">--</strong><span class="gui-timer__source"></span>`;
  const value = root.querySelector(".gui-timer__value") as HTMLElement;
  const source = root.querySelector(".gui-timer__source") as HTMLElement;
  host.replaceChildren(root);

  return {
    element: root,
    render(snapshot: CountdownSnapshot) {
      value.textContent = String(snapshot.remainingSec).padStart(2, "0");
      source.textContent = snapshot.source === "sdk" ? "SDK" : "local";
      root.classList.toggle("is-urgent", snapshot.urgent);
      root.classList.toggle("is-expired", snapshot.expired);
      root.setAttribute("aria-label", `${label} ${snapshot.remainingSec} giây`);
    },
    destroy() {
      root.remove();
    }
  };
}
