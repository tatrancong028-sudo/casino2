export type ClockSample = {
  clientSendAt: number;
  serverRecvAt: number;
  serverSendAt: number;
  clientRecvAt: number;
};

export type ClockOffset = {
  offsetMs: number;
  rttMs: number;
};

export function computeTimeOffset(sample: ClockSample): ClockOffset {
  const offsetMs =
    (sample.serverRecvAt - sample.clientSendAt + (sample.serverSendAt - sample.clientRecvAt)) / 2;
  const rttMs =
    sample.clientRecvAt - sample.clientSendAt - (sample.serverSendAt - sample.serverRecvAt);
  return { offsetMs, rttMs };
}

export function serverNow(offsetMs: number, clientNow = Date.now()): number {
  return clientNow + offsetMs;
}

export function isClockSample(value: unknown): value is ClockSample {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.clientSendAt === "number" &&
    Number.isFinite(record.clientSendAt) &&
    typeof record.serverRecvAt === "number" &&
    Number.isFinite(record.serverRecvAt) &&
    typeof record.serverSendAt === "number" &&
    Number.isFinite(record.serverSendAt) &&
    typeof record.clientRecvAt === "number" &&
    Number.isFinite(record.clientRecvAt)
  );
}
