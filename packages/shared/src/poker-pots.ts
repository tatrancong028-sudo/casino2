import { RANKS_52, SUITS, type Card } from "./deck.js";
import { comparePokerHands, evaluateSevenCardHand, type PokerHand } from "./poker-eval.js";

/** Ring-game seats allowed at showdown, matching PK-T01. */
export const POKER_MIN_PLAYERS = 2;
export const POKER_MAX_PLAYERS = 9;

export type PokerPotKind = "main" | "side";

export type PokerPotPlayer = {
  readonly id: string;
  /** Clockwise seat index. Higher seats sit to the left of lower seats. */
  readonly seat: number;
  /** Integer xu put into this hand. */
  readonly contributed: number;
  readonly folded: boolean;
  /** Two hole cards. Required for every player who has not folded at showdown. */
  readonly holeCards?: readonly Card[];
};

export type PokerPotLayer = {
  readonly kind: PokerPotKind;
  /** 0 = main pot, then side pots in the order they are built. */
  readonly index: number;
  readonly amount: number;
  /** Players who put chips into this layer, including folders. */
  readonly contributors: readonly string[];
  /** Live players who can win this pot. */
  readonly eligible: readonly string[];
};

export type PokerRefund = {
  readonly playerId: string;
  readonly amount: number;
};

export type PokerPotBuild = {
  readonly pots: readonly PokerPotLayer[];
  readonly refunds: readonly PokerRefund[];
  readonly potTotal: number;
};

export type PokerPotAward = {
  readonly potIndex: number;
  readonly kind: PokerPotKind;
  readonly amount: number;
  readonly winners: readonly string[];
  /** Xu paid to each winner of this pot, including odd leftover chips. */
  readonly payouts: Readonly<Record<string, number>>;
};

export type PokerSettlement = {
  readonly pots: readonly PokerPotLayer[];
  readonly refunds: readonly PokerRefund[];
  readonly awards: readonly PokerPotAward[];
  /** Total xu returned to each player: refunds plus pot awards. */
  readonly payouts: Readonly<Record<string, number>>;
  readonly hands: Readonly<Record<string, PokerHand>>;
};

const RANK_SET = new Set<string>(RANKS_52);
const SUIT_SET = new Set<string>(SUITS);

function assertIntegerCoins(amount: number, label: string): void {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new Error(`${label} must be a non-negative integer xu amount`);
  }
}

function assertCard(card: Card): void {
  if (!RANK_SET.has(card.rank) || !SUIT_SET.has(card.suit) || typeof card.code !== "string") {
    throw new Error(`card is not from the 52-card deck: ${card.code}`);
  }
}

function cardKey(card: Card): string {
  return `${card.rank}:${card.suit}`;
}

function addPayout(target: Record<string, number>, playerId: string, amount: number): void {
  target[playerId] = (target[playerId] ?? 0) + amount;
}

function validatePlayers(players: readonly PokerPotPlayer[]): void {
  if (players.length < POKER_MIN_PLAYERS || players.length > POKER_MAX_PLAYERS) {
    throw new Error(`poker pots require ${POKER_MIN_PLAYERS}-${POKER_MAX_PLAYERS} players, got ${players.length}`);
  }
  const ids = new Set<string>();
  const seats = new Set<number>();
  for (const player of players) {
    if (!player.id) {
      throw new Error("player id is required");
    }
    if (ids.has(player.id)) {
      throw new Error(`duplicate player id: ${player.id}`);
    }
    ids.add(player.id);
    if (!Number.isInteger(player.seat) || player.seat < 0) {
      throw new Error(`seat must be a non-negative integer: ${player.id}`);
    }
    if (seats.has(player.seat)) {
      throw new Error(`duplicate seat: ${player.seat}`);
    }
    seats.add(player.seat);
    assertIntegerCoins(player.contributed, `contribution for ${player.id}`);
  }
}

function livePlayers(players: readonly PokerPotPlayer[]): PokerPotPlayer[] {
  return players.filter((player) => !player.folded);
}

/**
 * Clockwise order starting at the first seat left of the dealer.
 * The dealer, if present, is last.
 */
export function seatsLeftOfDealer(seats: readonly number[], dealerSeat: number): number[] {
  if (!Number.isInteger(dealerSeat) || dealerSeat < 0) {
    throw new Error("dealerSeat must be a non-negative integer");
  }
  const unique = [...new Set(seats)];
  if (unique.length !== seats.length) {
    throw new Error("seat list must be unique");
  }
  for (const seat of unique) {
    if (!Number.isInteger(seat) || seat < 0) {
      throw new Error("seat must be a non-negative integer");
    }
  }
  const ordered = [...new Set([...unique, dealerSeat])].sort((a, b) => a - b);
  const dealerIndex = ordered.indexOf(dealerSeat);
  return [...ordered.slice(dealerIndex + 1), ...ordered.slice(0, dealerIndex + 1)].filter((seat) =>
    unique.includes(seat)
  );
}

/**
 * Refund the unmatched top of a bet, then slice remaining contributions into
 * a main pot and one side pot per distinct all-in / contribution level.
 */
export function buildPokerPots(players: readonly PokerPotPlayer[]): PokerPotBuild {
  validatePlayers(players);

  const remaining = new Map(players.map((player) => [player.id, player.contributed]));
  const refunds: PokerRefund[] = [];

  const ranked = players
    .slice()
    .sort((a, b) => b.contributed - a.contributed || a.seat - b.seat);
  const top = ranked[0];
  const second = ranked[1];
  if (top && second && top.contributed > second.contributed) {
    const amount = top.contributed - second.contributed;
    remaining.set(top.id, second.contributed);
    refunds.push({ playerId: top.id, amount });
  }

  const levels = [...new Set([...remaining.values()].filter((amount) => amount > 0))].sort((a, b) => a - b);
  const pots: PokerPotLayer[] = [];
  let previous = 0;
  for (const level of levels) {
    const layer = level - previous;
    const contributors = players.filter((player) => (remaining.get(player.id) ?? 0) >= level);
    const amount = layer * contributors.length;
    if (amount === 0) {
      previous = level;
      continue;
    }
    const eligible = contributors.filter((player) => !player.folded).map((player) => player.id);
    pots.push({
      kind: pots.length === 0 ? "main" : "side",
      index: pots.length,
      amount,
      contributors: contributors.map((player) => player.id),
      eligible
    });
    previous = level;
  }

  const potTotal = pots.reduce((sum, pot) => sum + pot.amount, 0);
  return { pots, refunds, potTotal };
}

/** Split `amount` equally. Leftover chips go one-by-one to winners closest left of the dealer. */
export function splitPotAmount(
  amount: number,
  winnerIds: readonly string[],
  players: readonly PokerPotPlayer[],
  dealerSeat: number
): Record<string, number> {
  assertIntegerCoins(amount, "pot amount");
  if (winnerIds.length === 0) {
    throw new Error("cannot split a pot with no winners");
  }
  const byId = new Map(players.map((player) => [player.id, player]));
  const winners = winnerIds.map((id) => {
    const player = byId.get(id);
    if (!player) {
      throw new Error(`unknown winner: ${id}`);
    }
    return player;
  });
  const order = seatsLeftOfDealer(
    players.map((player) => player.seat),
    dealerSeat
  );
  const rank = new Map(order.map((seat, index) => [seat, index]));
  winners.sort((a, b) => (rank.get(a.seat) ?? 0) - (rank.get(b.seat) ?? 0));

  const share = Math.floor(amount / winners.length);
  let remainder = amount % winners.length;
  const payouts: Record<string, number> = {};
  for (const winner of winners) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) {
      remainder -= 1;
    }
    payouts[winner.id] = share + extra;
  }
  return payouts;
}

function takeHoleCards(player: PokerPotPlayer): readonly [Card, Card] {
  const hole = player.holeCards;
  if (!hole || hole.length !== 2) {
    throw new Error(`player ${player.id} must show exactly 2 hole cards`);
  }
  const first = hole[0];
  const second = hole[1];
  if (!first || !second) {
    throw new Error(`player ${player.id} must show exactly 2 hole cards`);
  }
  return [first, second];
}

function evaluateLiveHands(
  players: readonly PokerPotPlayer[],
  board: readonly Card[]
): Record<string, PokerHand> {
  if (board.length !== 5) {
    throw new Error(`showdown requires 5 board cards, got ${board.length}`);
  }
  const seen = new Set<string>();
  for (const card of board) {
    assertCard(card);
    const key = cardKey(card);
    if (seen.has(key)) {
      throw new Error(`duplicate card at showdown: ${card.code}`);
    }
    seen.add(key);
  }

  const hands: Record<string, PokerHand> = {};
  for (const player of livePlayers(players)) {
    const hole = takeHoleCards(player);
    for (const card of hole) {
      assertCard(card);
      const key = cardKey(card);
      if (seen.has(key)) {
        throw new Error(`duplicate card at showdown: ${card.code}`);
      }
      seen.add(key);
    }
    hands[player.id] = evaluateSevenCardHand([...hole, ...board]);
  }
  return hands;
}

function winnersOf(
  eligible: readonly string[],
  liveIds: readonly string[],
  hands: Readonly<Record<string, PokerHand>>
): string[] {
  const contestants = eligible.length > 0 ? eligible : liveIds;
  if (contestants.length === 0) {
    throw new Error("pot has no remaining player to award");
  }
  if (contestants.length === 1) {
    return [contestants[0] as string];
  }
  let best = contestants[0] as string;
  let bestHand = hands[best];
  if (!bestHand) {
    throw new Error(`missing evaluated hand for ${best}`);
  }
  const winners = [best];
  for (let i = 1; i < contestants.length; i += 1) {
    const id = contestants[i] as string;
    const hand = hands[id];
    if (!hand) {
      throw new Error(`missing evaluated hand for ${id}`);
    }
    const cmp = comparePokerHands(hand, bestHand);
    if (cmp > 0) {
      best = id;
      bestHand = hand;
      winners.length = 0;
      winners.push(id);
    } else if (cmp === 0) {
      winners.push(id);
    }
  }
  return winners;
}

/**
 * Build pots, evaluate 7-card hands with PK-T03, and award main / side / split pots.
 * Odd leftover chips go to the winner closest to the dealer, then clockwise.
 */
export function settlePokerPots(input: {
  readonly players: readonly PokerPotPlayer[];
  readonly board: readonly Card[];
  readonly dealerSeat: number;
}): PokerSettlement {
  const { players, board, dealerSeat } = input;
  validatePlayers(players);
  if (!Number.isInteger(dealerSeat) || dealerSeat < 0) {
    throw new Error("dealerSeat must be a non-negative integer");
  }

  const built = buildPokerPots(players);
  const live = livePlayers(players);
  if (live.length === 0) {
    throw new Error("at least one player must remain in the hand");
  }

  const payouts: Record<string, number> = {};
  for (const player of players) {
    payouts[player.id] = 0;
  }
  for (const refund of built.refunds) {
    addPayout(payouts, refund.playerId, refund.amount);
  }

  const awards: PokerPotAward[] = [];
  const liveIds = live.map((player) => player.id);
  const hands = live.length === 1 ? {} : evaluateLiveHands(players, board);

  for (const pot of built.pots) {
    const soleLive = live[0];
    const winners =
      live.length === 1 && soleLive
        ? [soleLive.id]
        : winnersOf(pot.eligible, liveIds, hands);
    const potPayouts = splitPotAmount(pot.amount, winners, players, dealerSeat);
    for (const [playerId, amount] of Object.entries(potPayouts)) {
      addPayout(payouts, playerId, amount);
    }
    awards.push({
      potIndex: pot.index,
      kind: pot.kind,
      amount: pot.amount,
      winners,
      payouts: potPayouts
    });
  }

  return {
    pots: built.pots,
    refunds: built.refunds,
    awards,
    payouts,
    hands
  };
}
