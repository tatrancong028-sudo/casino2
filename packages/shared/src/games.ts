export const GAME_CODES = [
  "tai-xiu",
  "slot",
  "baccarat",
  "poker",
  "tien-len",
  "ba-cay",
  "xoc-dia",
  "lo-de",
  "bau-cua"
] as const;

export type GameCode = (typeof GAME_CODES)[number];
