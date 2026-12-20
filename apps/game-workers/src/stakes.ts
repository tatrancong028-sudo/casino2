export const PVP_GAMES = ["poker", "tien-len", "ba-cay"] as const;
export type PvpGameCode = (typeof PVP_GAMES)[number];

export type StakeLevel = {
  stakeXu: number;
  minBalanceXu: number;
};

export type PvpTableSpec = {
  gameCode: PvpGameCode;
  minPlayers: number;
  maxPlayers: number;
  stakes: readonly StakeLevel[];
};

const STAKE_LEVELS: readonly StakeLevel[] = [
  { stakeXu: 10, minBalanceXu: 10 },
  { stakeXu: 50, minBalanceXu: 50 },
  { stakeXu: 100, minBalanceXu: 100 },
  { stakeXu: 500, minBalanceXu: 500 },
  { stakeXu: 1000, minBalanceXu: 1000 }
];

export const PVP_TABLE_SPECS: Record<PvpGameCode, PvpTableSpec> = {
  poker: { gameCode: "poker", minPlayers: 2, maxPlayers: 6, stakes: STAKE_LEVELS },
  "tien-len": { gameCode: "tien-len", minPlayers: 2, maxPlayers: 4, stakes: STAKE_LEVELS },
  "ba-cay": { gameCode: "ba-cay", minPlayers: 2, maxPlayers: 8, stakes: STAKE_LEVELS }
};

export function isPvpGame(value: string): value is PvpGameCode {
  return (PVP_GAMES as readonly string[]).includes(value);
}

export function tableSpec(gameCode: string): PvpTableSpec {
  if (!isPvpGame(gameCode)) {
    throw new Error(`unsupported pvp game: ${gameCode}`);
  }
  return PVP_TABLE_SPECS[gameCode];
}

export function stakeLevel(gameCode: string, stakeXu: number): StakeLevel {
  const spec = tableSpec(gameCode);
  const found = spec.stakes.find((level) => level.stakeXu === stakeXu);
  if (!found) {
    throw new Error(`unsupported stake: ${stakeXu}`);
  }
  return found;
}

export function listStakeLevels(gameCode: string): readonly StakeLevel[] {
  return tableSpec(gameCode).stakes;
}
