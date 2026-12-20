import assert from "node:assert/strict";
import test from "node:test";
import {
  BANKER_THIRD_CARD_MATRIX,
  BaccaratShoeManager,
  RANKS_52,
  baccaratCardValue,
  baccaratHandScore,
  baccaratOutcome,
  bankerDrawsThirdCard,
  isBaccaratNatural,
  playBaccaratHand,
  playerDrawsThirdCard,
  resolveBaccaratHand,
  type Card,
  type Rank,
  type RandomInt,
  type Suit
} from "../src/index.ts";

function identityRng(): RandomInt {
  return (_min, maxExclusive) => maxExclusive - 1;
}

function card(rank: Rank, suit: Suit = "spades"): Card {
  const suitCode = { clubs: "c", diamonds: "d", hearts: "h", spades: "s" }[suit];
  return { rank, suit, code: `${rank.toLowerCase()}${suitCode}` };
}

function rankForValue(value: number): Rank {
  if (value === 0) {
    return "K";
  }
  if (value === 1) {
    return "A";
  }
  return String(value) as Rank;
}

function twoCardHand(score: number): [Card, Card] {
  return [card(rankForValue(score)), card("10")];
}

function queueDraw(cards: Card[]): () => Card {
  const remaining = cards.slice();
  return () => {
    const next = remaining.shift();
    if (!next) {
      throw new Error("test draw queue is empty");
    }
    return next;
  };
}

function openingCards(playerScore: number, bankerScore: number): Card[] {
  const [p1, p2] = twoCardHand(playerScore);
  const [b1, b2] = twoCardHand(bankerScore);
  return [p1, b1, p2, b2];
}

test("Baccarat card values are A=1, 2-9 face, 10/J/Q/K=0", () => {
  assert.equal(baccaratCardValue("A"), 1);
  assert.equal(baccaratCardValue("2"), 2);
  assert.equal(baccaratCardValue("9"), 9);
  assert.equal(baccaratCardValue("10"), 0);
  assert.equal(baccaratCardValue("J"), 0);
  assert.equal(baccaratCardValue("Q"), 0);
  assert.equal(baccaratCardValue("K"), 0);
  for (const rank of RANKS_52) {
    const value = baccaratCardValue(rank);
    assert.equal(value >= 0 && value <= 9, true);
  }
});

test("hand score is the sum of card values modulo 10", () => {
  assert.equal(baccaratHandScore([card("A"), card("9")]), 0);
  assert.equal(baccaratHandScore([card("7"), card("8")]), 5);
  assert.equal(baccaratHandScore([card("K"), card("Q")]), 0);
  assert.equal(baccaratHandScore([card("9"), card("9"), card("9")]), 7);
  assert.equal(baccaratHandScore([card("4"), card("5"), card("J")]), 9);
  assert.throws(() => baccaratHandScore([card("A")]), /2 or 3 cards/);
});

test("Natural is a two-card total of 8 or 9", () => {
  assert.equal(isBaccaratNatural(8), true);
  assert.equal(isBaccaratNatural(9), true);
  assert.equal(isBaccaratNatural(7), false);
  assert.equal(isBaccaratNatural(0), false);
});

test("Player draws on 0-5 and stands on 6-7 when there is no Natural", () => {
  for (let player = 0; player <= 7; player += 1) {
    for (let banker = 0; banker <= 7; banker += 1) {
      const shouldDraw = player <= 5;
      assert.equal(
        playerDrawsThirdCard(player, banker),
        shouldDraw,
        `Player ${player} vs Banker ${banker}`
      );
    }
  }
});

test("Natural blocks every third-card draw, including Player 0-5", () => {
  for (const natural of [8, 9]) {
    for (let other = 0; other <= 9; other += 1) {
      assert.equal(playerDrawsThirdCard(natural, other), false);
      assert.equal(playerDrawsThirdCard(other, natural), false);
      assert.equal(bankerDrawsThirdCard(natural, other, null), false);
      assert.equal(bankerDrawsThirdCard(other, natural, null), false);
    }
  }
});

test("Banker draws 0-5 and stands 6-7 when Player stood", () => {
  for (const player of [6, 7]) {
    for (let banker = 0; banker <= 7; banker += 1) {
      assert.equal(
        bankerDrawsThirdCard(banker, player, null),
        banker <= 5,
        `Banker ${banker} when Player stood on ${player}`
      );
    }
  }
});

test("Banker third-card matrix covers every K x T draw and stand", () => {
  assert.equal(BANKER_THIRD_CARD_MATRIX.length, 8);
  let draws = 0;
  let stands = 0;
  for (let banker = 0; banker <= 7; banker += 1) {
    const row = BANKER_THIRD_CARD_MATRIX[banker];
    assert.equal(row?.length, 10);
    for (let third = 0; third <= 9; third += 1) {
      const expected = row?.[third] === "R";
      if (expected) {
        draws += 1;
      } else {
        stands += 1;
      }
      for (let player = 0; player <= 5; player += 1) {
        assert.equal(
          bankerDrawsThirdCard(banker, player, third),
          expected,
          `Banker ${banker} vs Player ${player} with T=${third}`
        );
      }
    }
  }
  assert.equal(draws, 51);
  assert.equal(stands, 29);
});

test("resolved hands follow deal order and the third-card rules", () => {
  const natural = resolveBaccaratHand(
    queueDraw([...openingCards(8, 7), card("2"), card("3")])
  );
  assert.equal(natural.natural, true);
  assert.equal(natural.playerDrewThird, false);
  assert.equal(natural.bankerDrewThird, false);
  assert.equal(natural.playerCards.length, 2);
  assert.equal(natural.bankerCards.length, 2);
  assert.equal(natural.outcome, "player");

  const playerFiveBankerThree = resolveBaccaratHand(
    queueDraw([...openingCards(5, 3), card("8"), card("9")])
  );
  assert.equal(playerFiveBankerThree.playerDrewThird, true);
  assert.equal(playerFiveBankerThree.playerThirdCardValue, 8);
  assert.equal(playerFiveBankerThree.bankerDrewThird, false);
  assert.equal(playerFiveBankerThree.playerScore, 3);
  assert.equal(playerFiveBankerThree.bankerScore, 3);
  assert.equal(playerFiveBankerThree.outcome, "tie");

  const playerSixBankerFive = resolveBaccaratHand(
    queueDraw([...openingCards(6, 5), card("A")])
  );
  assert.equal(playerSixBankerFive.playerDrewThird, false);
  assert.equal(playerSixBankerFive.bankerDrewThird, true);
  assert.equal(playerSixBankerFive.bankerScore, 6);
  assert.deepEqual(
    playerSixBankerFive.playerCards.map((item) => item.rank),
    ["6", "10"]
  );

  const bothDraw = resolveBaccaratHand(
    queueDraw([...openingCards(4, 2), card("3"), card("K")])
  );
  assert.equal(bothDraw.playerDrewThird, true);
  assert.equal(bothDraw.bankerDrewThird, true);
  assert.equal(bothDraw.playerCards.length, 3);
  assert.equal(bothDraw.bankerCards.length, 3);
  assert.equal(bothDraw.playerScore, 7);
  assert.equal(bothDraw.bankerScore, 2);
});

test("playBaccaratHand deals from the BC-T03 shoe and closes the hand", () => {
  const shoe = new BaccaratShoeManager({ randomInt: identityRng() });
  const before = shoe.remaining;
  const hand = playBaccaratHand(shoe);
  const used = hand.playerCards.length + hand.bankerCards.length;
  assert.equal(used >= 4 && used <= 6, true);
  assert.equal(shoe.remaining, before - used);
  assert.equal(shoe.handOpen, false);
  assert.equal(hand.playerScore, baccaratHandScore(hand.playerCards));
  assert.equal(hand.bankerScore, baccaratHandScore(hand.bankerCards));
  assert.equal(hand.outcome, baccaratOutcome(hand.playerScore, hand.bankerScore));

  for (const dealt of [...hand.playerCards, ...hand.bankerCards]) {
    assert.equal(shoe.burnedCards.includes(dealt), false);
    assert.equal(shoe.remainingCards().includes(dealt), false);
  }
});

test("hands dealt from the shoe match the third-card matrix", () => {
  const shoe = new BaccaratShoeManager({ randomInt: identityRng() });
  for (let i = 0; i < 40; i += 1) {
    const hand = playBaccaratHand(shoe);
    assert.equal(
      hand.playerDrewThird,
      playerDrawsThirdCard(hand.playerTwoCardScore, hand.bankerTwoCardScore)
    );
    assert.equal(
      hand.bankerDrewThird,
      bankerDrawsThirdCard(
        hand.bankerTwoCardScore,
        hand.playerTwoCardScore,
        hand.playerThirdCardValue
      )
    );
    assert.equal(hand.playerCards.length, hand.playerDrewThird ? 3 : 2);
    assert.equal(hand.bankerCards.length, hand.bankerDrewThird ? 3 : 2);
    if (hand.natural) {
      assert.equal(hand.playerDrewThird, false);
      assert.equal(hand.bankerDrewThird, false);
    }
  }
});

test("invalid scores and mismatched third-card arguments are rejected", () => {
  assert.throws(() => playerDrawsThirdCard(-1, 4), /0 to 9/);
  assert.throws(() => bankerDrawsThirdCard(3, 4, null), /required when Player drew/);
  assert.throws(() => bankerDrawsThirdCard(3, 6, 8), /absent when Player stood/);
  assert.throws(() => bankerDrawsThirdCard(4, 8, 2), /Natural hands/);
});
