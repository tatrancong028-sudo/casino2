export const COIN_UNIT = "xu" as const;

export function formatXu(amount: number): string {
  const value = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  return `${value.toLocaleString("vi-VN")} ${COIN_UNIT}`;
}

export function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}
