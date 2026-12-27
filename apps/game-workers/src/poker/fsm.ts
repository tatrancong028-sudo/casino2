import { Deck, type Card } from "@casino/shared";
import type { PvpRoom, RoomManager } from "../rooms.js";
import { PokerFsmError } from "./errors.js";

/** Public Poker table streets from PK-T01 / PK-T05. */
export const POKER_STREETS = [
  "WAITING",
  "BLINDS",
  "PREFLOP",
  "FLOP",
  "TURN",
  "RIVER",
  "SHOWDOWN"
] as const;

export type PokerStreet = (typeof POKER_STREETS)[number];

export const POKER_ACTIONS = ["FOLD", "CHECK", "CALL", "BET", "RAISE", "ALL_IN"] as const;
export type PokerActionType = (typeof POKER_ACTIONS)[number];

const BETTING_STREETS: readonly PokerStreet[] = ["PREFLOP", "FLOP", "TURN", "RIVER"];

const NEXT_STREET: Record<PokerStreet, PokerStreet | null> = {
  WAITING: "BLINDS",
  BLINDS: "PREFLOP",
  PREFLOP: "FLOP",
  FLOP: "TURN",
  TURN: "RIVER",
  RIVER: "SHOWDOWN",
  SHOWDOWN: null
};

export type PokerBlinds = {
  smallBlindXu: number;
  bigBlindXu: number;
};

export type PokerPlayerState = {
  userId: string;
  seat: number;
  stackXu: number;
  streetBetXu: number;
  contributedXu: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  /** Present on the public snapshot only at a contested showdown. */
  holeCards?: Card[];
};

export type PokerHandSnapshot = {
  game: "poker";
  roomId: string;
  handNumber: number;
  street: PokerStreet;
  dealerSeat: number | null;
  smallBlindSeat: number | null;
  bigBlindSeat: number | null;
  smallBlindXu: number;
  bigBlindXu: number;
  currentBetXu: number;
  potXu: number;
  toActUserId: string | null;
  toActSeat: number | null;
  uncontested: boolean;
  board: Card[];
  players: PokerPlayerState[];
};

/** Per-seat view. Hole cards here belong only to `viewerUserId`. */
export type PokerSeatView = PokerHandSnapshot & {
  viewerUserId: string;
  holeCards: Card[];
};

export type PokerActionInput = {
  userId: string;
  type: PokerActionType;
  /** Raise-to total on this street. Used by BET and RAISE. */
  amountXu?: number;
};

export type StartPokerHandInput = {
  roomId: string;
  /** Table stacks for this hand. Buy-in lock stays in PK-T07. */
  stacksXu?: Record<string, number>;
};

export type PokerTableFsmOptions = {
  rooms: RoomManager;
};

type TableMemory = {
  roomId: string;
  handNumber: number;
  dealerSeat: number | null;
  hand: HandState | null;
};

type HandPlayer = PokerPlayerState & {
  holeCards: Card[];
};

type HandState = {
  roomId: string;
  handNumber: number;
  street: PokerStreet;
  dealerSeat: number;
  smallBlindSeat: number;
  bigBlindSeat: number;
  smallBlindXu: number;
  bigBlindXu: number;
  currentBetXu: number;
  potXu: number;
  toActSeat: number | null;
  uncontested: boolean;
  deck: Deck;
  board: Card[];
  burns: Card[];
  players: HandPlayer[];
};

export function blindsFromStake(stakeXu: number): PokerBlinds {
  if (!Number.isInteger(stakeXu) || stakeXu <= 0) {
    throw new PokerFsmError("INVALID_STAKE", "stakeXu must be a positive integer");
  }
  return {
    smallBlindXu: Math.max(1, Math.floor(stakeXu / 2)),
    bigBlindXu: stakeXu
  };
}

export function isPokerStreet(value: string): value is PokerStreet {
  return (POKER_STREETS as readonly string[]).includes(value);
}

export function isBettingStreet(street: PokerStreet): boolean {
  return BETTING_STREETS.includes(street);
}

export function nextClockwiseSeat(seats: readonly number[], fromSeat: number): number {
  if (seats.length === 0) {
    throw new PokerFsmError("NO_SEATS", "No occupied seats");
  }
  const ordered = [...seats].sort((a, b) => a - b);
  for (const seat of ordered) {
    if (seat > fromSeat) return seat;
  }
  return ordered[0];
}

function cloneCard(card: Card): Card {
  return { rank: card.rank, suit: card.suit, code: card.code };
}

function cloneCards(cards: readonly Card[]): Card[] {
  return cards.map(cloneCard);
}

function clonePublicPlayer(player: HandPlayer, revealHoleCards: boolean): PokerPlayerState {
  const state: PokerPlayerState = {
    userId: player.userId,
    seat: player.seat,
    stackXu: player.stackXu,
    streetBetXu: player.streetBetXu,
    contributedXu: player.contributedXu,
    folded: player.folded,
    allIn: player.allIn,
    acted: player.acted
  };
  if (revealHoleCards && !player.folded) {
    state.holeCards = cloneCards(player.holeCards);
  }
  return state;
}

function requirePositiveInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new PokerFsmError("INVALID_AMOUNT", `${field} must be a non-negative integer`);
  }
  return value;
}

function defaultStackXu(bigBlindXu: number): number {
  return 40 * bigBlindXu;
}

function contestedShowdown(hand: HandState): boolean {
  return hand.street === "SHOWDOWN" && !hand.uncontested && liveCount(hand) > 1;
}

function liveCount(hand: HandState): number {
  return hand.players.filter((player) => !player.folded).length;
}

/**
 * Poker table FSM for one or more CORE-T28 rooms.
 * Seats come from the verified room manager. Buy-in, side pots, and
 * Hold'em action legality beyond turn order stay in later tasks.
 */
export function createPokerTableFsm(options: PokerTableFsmOptions) {
  const rooms = options.rooms;
  const tables = new Map<string, TableMemory>();

  function memory(roomId: string): TableMemory {
    const existing = tables.get(roomId);
    if (existing) return existing;
    const created: TableMemory = {
      roomId,
      handNumber: 0,
      dealerSeat: null,
      hand: null
    };
    tables.set(roomId, created);
    return created;
  }

  function snapshotOf(table: TableMemory): PokerHandSnapshot {
    const hand = table.hand;
    if (!hand) {
      const blinds = { smallBlindXu: 0, bigBlindXu: 0 };
      return {
        game: "poker",
        roomId: table.roomId,
        handNumber: table.handNumber,
        street: "WAITING",
        dealerSeat: table.dealerSeat,
        smallBlindSeat: null,
        bigBlindSeat: null,
        smallBlindXu: blinds.smallBlindXu,
        bigBlindXu: blinds.bigBlindXu,
        currentBetXu: 0,
        potXu: 0,
        toActUserId: null,
        toActSeat: null,
        uncontested: false,
        board: [],
        players: []
      };
    }
    const actor = hand.players.find((player) => player.seat === hand.toActSeat) ?? null;
    const reveal = contestedShowdown(hand);
    return {
      game: "poker",
      roomId: hand.roomId,
      handNumber: hand.handNumber,
      street: hand.street,
      dealerSeat: hand.dealerSeat,
      smallBlindSeat: hand.smallBlindSeat,
      bigBlindSeat: hand.bigBlindSeat,
      smallBlindXu: hand.smallBlindXu,
      bigBlindXu: hand.bigBlindXu,
      currentBetXu: hand.currentBetXu,
      potXu: hand.potXu,
      toActUserId: actor?.userId ?? null,
      toActSeat: hand.toActSeat,
      uncontested: hand.uncontested,
      board: cloneCards(hand.board),
      players: hand.players.map((player) => clonePublicPlayer(player, reveal))
    };
  }

  function playerAt(hand: HandState, seat: number): HandPlayer {
    const player = hand.players.find((entry) => entry.seat === seat);
    if (!player) throw new PokerFsmError("SEAT_EMPTY", `No player at seat ${seat}`);
    return player;
  }

  function occupiedSeats(players: HandPlayer[]): number[] {
    return players.map((player) => player.seat);
  }

  function livePlayers(hand: HandState): HandPlayer[] {
    return hand.players.filter((player) => !player.folded);
  }

  function actors(hand: HandState): HandPlayer[] {
    return livePlayers(hand).filter((player) => !player.allIn);
  }

  function nextActorSeat(hand: HandState, fromSeat: number): number | null {
    const seats = occupiedSeats(hand.players);
    if (seats.length === 0) return null;
    let cursor = fromSeat;
    for (let i = 0; i < seats.length; i += 1) {
      cursor = nextClockwiseSeat(seats, cursor);
      const player = playerAt(hand, cursor);
      if (!player.folded && !player.allIn) return cursor;
    }
    return null;
  }

  function firstPreflopActor(hand: HandState): number | null {
    if (hand.players.length === 2) {
      const dealer = playerAt(hand, hand.dealerSeat);
      if (!dealer.folded && !dealer.allIn) return dealer.seat;
      return nextActorSeat(hand, hand.dealerSeat);
    }
    return nextActorSeat(hand, hand.bigBlindSeat);
  }

  function firstPostflopActor(hand: HandState): number | null {
    if (hand.players.length === 2) {
      const bb = playerAt(hand, hand.bigBlindSeat);
      if (!bb.folded && !bb.allIn) return bb.seat;
      return nextActorSeat(hand, hand.bigBlindSeat);
    }
    return nextActorSeat(hand, hand.dealerSeat);
  }

  function postChips(player: HandPlayer, amountXu: number): number {
    const posted = Math.min(player.stackXu, Math.max(0, amountXu));
    player.stackXu -= posted;
    player.streetBetXu += posted;
    player.contributedXu += posted;
    if (player.stackXu === 0) player.allIn = true;
    return posted;
  }

  function collectStreet(hand: HandState): void {
    for (const player of hand.players) {
      hand.potXu += player.streetBetXu;
      player.streetBetXu = 0;
      player.acted = false;
    }
    hand.currentBetXu = 0;
  }

  function bettingRoundBalanced(hand: HandState): boolean {
    const live = livePlayers(hand);
    if (live.length <= 1) return true;
    const stillActing = actors(hand);
    if (stillActing.length === 0) return true;
    return stillActing.every(
      (player) => player.acted && player.streetBetXu === hand.currentBetXu
    );
  }

  function dealHoleCards(hand: HandState): void {
    const seats = occupiedSeats(hand.players);
    let cursor = hand.dealerSeat;
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; i < seats.length; i += 1) {
        cursor = nextClockwiseSeat(seats, cursor);
        playerAt(hand, cursor).holeCards.push(hand.deck.dealOne());
      }
    }
  }

  function dealBoardStreet(hand: HandState, street: PokerStreet): void {
    if (street === "FLOP") {
      hand.burns.push(hand.deck.dealOne());
      hand.board.push(...hand.deck.deal(3));
      return;
    }
    if (street === "TURN" || street === "RIVER") {
      hand.burns.push(hand.deck.dealOne());
      hand.board.push(hand.deck.dealOne());
    }
  }

  function enterShowdown(hand: HandState): void {
    collectStreet(hand);
    hand.street = "SHOWDOWN";
    hand.toActSeat = null;
    hand.uncontested = livePlayers(hand).length <= 1;
  }

  function openBettingStreet(hand: HandState, street: PokerStreet): void {
    dealBoardStreet(hand, street);
    hand.street = street;
    hand.toActSeat = street === "PREFLOP" ? firstPreflopActor(hand) : firstPostflopActor(hand);
    if (actors(hand).length === 0 || (hand.toActSeat === null && bettingRoundBalanced(hand))) {
      advanceAfterRound(hand);
    }
  }

  function advanceAfterRound(hand: HandState): void {
    if (livePlayers(hand).length <= 1) {
      enterShowdown(hand);
      return;
    }
    const next = NEXT_STREET[hand.street];
    if (!next || next === "SHOWDOWN") {
      enterShowdown(hand);
      return;
    }
    collectStreet(hand);
    openBettingStreet(hand, next);
  }

  function maybeCloseRound(hand: HandState): void {
    if (!isBettingStreet(hand.street)) return;
    if (livePlayers(hand).length <= 1) {
      enterShowdown(hand);
      return;
    }
    if (!bettingRoundBalanced(hand)) {
      const current = hand.toActSeat;
      if (current === null) {
        hand.toActSeat = hand.street === "PREFLOP" ? firstPreflopActor(hand) : firstPostflopActor(hand);
      }
      return;
    }
    advanceAfterRound(hand);
  }

  function applyAction(hand: HandState, player: HandPlayer, input: PokerActionInput): void {
    const type = input.type;
    if (type === "FOLD") {
      player.folded = true;
      player.acted = true;
      return;
    }
    if (type === "CHECK") {
      player.acted = true;
      return;
    }
    if (type === "CALL") {
      const need = Math.max(0, hand.currentBetXu - player.streetBetXu);
      postChips(player, need);
      player.acted = true;
      return;
    }
    if (type === "ALL_IN") {
      postChips(player, player.stackXu);
      if (player.streetBetXu > hand.currentBetXu) hand.currentBetXu = player.streetBetXu;
      player.acted = true;
      return;
    }
    if (type === "BET" || type === "RAISE") {
      const raiseTo = requirePositiveInt(input.amountXu, "amountXu");
      const need = Math.max(0, raiseTo - player.streetBetXu);
      postChips(player, need);
      if (player.streetBetXu > hand.currentBetXu) hand.currentBetXu = player.streetBetXu;
      player.acted = true;
      return;
    }
    throw new PokerFsmError("UNKNOWN_ACTION", `Unknown action ${String(type)}`);
  }

  async function loadPokerRoom(roomId: string): Promise<PvpRoom> {
    const room = await rooms.getRoom(roomId);
    if (room.gameCode !== "poker") {
      throw new PokerFsmError("NOT_POKER_ROOM", "Poker FSM only runs on a poker table");
    }
    if (room.status === "closed") {
      throw new PokerFsmError("ROOM_CLOSED", "Table is closed");
    }
    return room;
  }

  function chooseDealerSeat(table: TableMemory, seats: number[]): number {
    const ordered = [...seats].sort((a, b) => a - b);
    if (table.dealerSeat === null) return ordered[0];
    return nextClockwiseSeat(ordered, table.dealerSeat);
  }

  function assignBlinds(hand: HandState): void {
    const seats = occupiedSeats(hand.players);
    if (hand.players.length === 2) {
      hand.smallBlindSeat = hand.dealerSeat;
      hand.bigBlindSeat = nextClockwiseSeat(seats, hand.dealerSeat);
      return;
    }
    hand.smallBlindSeat = nextClockwiseSeat(seats, hand.dealerSeat);
    hand.bigBlindSeat = nextClockwiseSeat(seats, hand.smallBlindSeat);
  }

  async function startHand(input: StartPokerHandInput): Promise<PokerHandSnapshot> {
    const roomId = input.roomId.trim();
    if (!roomId) throw new PokerFsmError("INVALID_ID", "roomId is required");
    const room = await loadPokerRoom(roomId);
    const table = memory(roomId);
    if (table.hand && table.hand.street !== "SHOWDOWN" && table.hand.street !== "WAITING") {
      throw new PokerFsmError("HAND_IN_PROGRESS", "Finish the current hand before starting another");
    }

    const blinds = blindsFromStake(room.stakeXu);
    const seated = [...room.players].sort((a, b) => a.seat - b.seat);
    const players: HandPlayer[] = [];
    for (const seat of seated) {
      const stackXu =
        input.stacksXu && seat.userId in input.stacksXu
          ? requirePositiveInt(input.stacksXu[seat.userId], "stackXu")
          : defaultStackXu(blinds.bigBlindXu);
      if (stackXu <= 0) continue;
      players.push({
        userId: seat.userId,
        seat: seat.seat,
        stackXu,
        streetBetXu: 0,
        contributedXu: 0,
        folded: false,
        allIn: false,
        acted: false,
        holeCards: []
      });
    }

    if (players.length < room.minPlayers) {
      throw new PokerFsmError("NOT_ENOUGH_PLAYERS", "A poker hand needs at least two players with chips");
    }

    const dealerSeat = chooseDealerSeat(
      table,
      players.map((player) => player.seat)
    );
    table.handNumber += 1;
    const deck = Deck.standard52();
    deck.shuffle();
    const hand: HandState = {
      roomId,
      handNumber: table.handNumber,
      street: "BLINDS",
      dealerSeat,
      smallBlindSeat: dealerSeat,
      bigBlindSeat: dealerSeat,
      smallBlindXu: blinds.smallBlindXu,
      bigBlindXu: blinds.bigBlindXu,
      currentBetXu: 0,
      potXu: 0,
      toActSeat: null,
      uncontested: false,
      deck,
      board: [],
      burns: [],
      players
    };
    assignBlinds(hand);

    const sb = playerAt(hand, hand.smallBlindSeat);
    const bb = playerAt(hand, hand.bigBlindSeat);
    postChips(sb, hand.smallBlindXu);
    postChips(bb, hand.bigBlindXu);
    hand.currentBetXu = hand.bigBlindXu;
    dealHoleCards(hand);
    hand.street = "PREFLOP";
    hand.toActSeat = firstPreflopActor(hand);
    table.dealerSeat = dealerSeat;
    table.hand = hand;
    maybeCloseRound(hand);
    return snapshotOf(table);
  }

  async function act(roomId: string, input: PokerActionInput): Promise<PokerHandSnapshot> {
    const id = roomId.trim();
    await loadPokerRoom(id);
    const table = memory(id);
    const hand = table.hand;
    if (!hand || !isBettingStreet(hand.street)) {
      throw new PokerFsmError("NOT_BETTING", "No betting street is open");
    }
    if (!input.userId.trim()) throw new PokerFsmError("INVALID_ID", "userId is required");
    if (hand.toActSeat === null) {
      throw new PokerFsmError("NOT_BETTING", "No player is due to act");
    }
    const actor = playerAt(hand, hand.toActSeat);
    if (actor.userId !== input.userId) {
      throw new PokerFsmError("NOT_YOUR_TURN", "Action is out of turn");
    }
    applyAction(hand, actor, input);
    if (!bettingRoundBalanced(hand) && livePlayers(hand).length > 1) {
      hand.toActSeat = nextActorSeat(hand, actor.seat);
    }
    maybeCloseRound(hand);
    return snapshotOf(table);
  }

  async function getState(roomId: string): Promise<PokerHandSnapshot> {
    const id = roomId.trim();
    await loadPokerRoom(id);
    return snapshotOf(memory(id));
  }

  async function getSeatView(roomId: string, userId: string): Promise<PokerSeatView> {
    const id = roomId.trim();
    const viewerId = userId.trim();
    if (!viewerId) throw new PokerFsmError("INVALID_ID", "userId is required");
    await loadPokerRoom(id);
    const table = memory(id);
    const hand = table.hand;
    if (!hand) {
      throw new PokerFsmError("NOT_IN_HAND", "No poker hand is in progress");
    }
    const viewer = hand.players.find((player) => player.userId === viewerId);
    if (!viewer) {
      throw new PokerFsmError("NOT_IN_HAND", "Seat view is only available to a player in this hand");
    }
    return {
      ...snapshotOf(table),
      viewerUserId: viewer.userId,
      holeCards: cloneCards(viewer.holeCards)
    };
  }

  return {
    startHand,
    act,
    getState,
    getSeatView
  };
}

export type PokerTableFsm = ReturnType<typeof createPokerTableFsm>;
