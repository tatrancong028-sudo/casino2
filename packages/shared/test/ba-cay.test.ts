import assert from "node:assert/strict";
import test from "node:test";
import {
  BA_CAY_SUIT_ORDER,
  BaCayScoreError,
  baCayPointValue,
  compareBaCayCards,
  compareBaCayHands,
  createDeck36,
  scoreBaCayHand,
  type Card,
  type Rank36,
  type Suit
} from "../src/index.ts";

const SUIT_CODE: Record<Suit, string> = {
  clubs: "c",
  diamonds: "d",
  hearts: "h",
  spades: "s"
};

function card(rank: Rank36, suit: Suit): Card {
  return { rank, suit, code: `${rank.toLowerCase()}${SUIT_CODE[suit]}` };
}

function hand(...cards: Card[]): Card[] {
  return cards;
}

test("36-card deck cards all score and A is worth 1 point", () => {
  const deck = createDeck36();
  assert.equal(deck.length, 36);
  for (const item of deck) {
    const value = baCayPointValue(item);
    if (item.rank === "A") {
      assert.equal(value, 1);
    } else {
      assert.equal(value, Number(item.rank));
    }
  }
});

test("hand points are the 3-card total modulo 10, and remainder 0 is 10", () => {
  const twenty = scoreBaCayHand(
    hand(card("9", "spades"), card("9", "hearts"), card("2", "clubs"))
  );
  assert.equal(twenty.total, 20);
  assert.equal(twenty.points, 10);
  assert.equal(twenty.sap, false);

  const ten = scoreBaCayHand(
    hand(card("2", "diamonds"), card("3", "hearts"), card("5", "clubs"))
  );
  assert.equal(ten.total, 10);
  assert.equal(ten.points, 10);

  const eight = scoreBaCayHand(
    hand(card("9", "diamonds"), card("8", "hearts"), card("A", "spades"))
  );
  assert.equal(eight.total, 18);
  assert.equal(eight.points, 8);

  const aces = scoreBaCayHand(
    hand(card("A", "diamonds"), card("A", "hearts"), card("A", "clubs"))
  );
  assert.equal(aces.total, 3);
  assert.equal(aces.points, 3);
  assert.equal(aces.sap, true);
});

test("10 points ranks above 9 through 1", () => {
  const ten = hand(card("9", "diamonds"), card("9", "hearts"), card("2", "clubs"));
  const nine = hand(card("9", "spades"), card("8", "clubs"), card("2", "hearts"));
  const one = hand(card("2", "spades"), card("3", "hearts"), card("6", "clubs"));
  assert.equal(scoreBaCayHand(ten).points, 10);
  assert.equal(scoreBaCayHand(nine).points, 9);
  assert.equal(scoreBaCayHand(one).points, 1);
  assert.ok(compareBaCayHands(ten, nine) > 0);
  assert.ok(compareBaCayHands(nine, one) > 0);
  assert.ok(compareBaCayHands(ten, one) > 0);
});

test("suit order is Rô > Cơ > Chuồn > Bích and A Rô is the strongest card", () => {
  assert.deepEqual([...BA_CAY_SUIT_ORDER], ["diamonds", "hearts", "clubs", "spades"]);
  const aceDiamonds = card("A", "diamonds");
  const nineDiamonds = card("9", "diamonds");
  const aceHearts = card("A", "hearts");
  const nineHearts = card("9", "hearts");
  const aceClubs = card("A", "clubs");
  const aceSpades = card("A", "spades");

  assert.ok(compareBaCayCards(aceDiamonds, nineDiamonds) > 0);
  assert.ok(compareBaCayCards(aceHearts, nineDiamonds) > 0);
  const aceHeartsHand = hand(card("A", "hearts"), card("3", "clubs"), card("4", "spades"));
  const nineDiamondsHand = hand(card("9", "diamonds"), card("2", "hearts"), card("7", "spades"));
  assert.equal(scoreBaCayHand(aceHeartsHand).points, 8);
  assert.equal(scoreBaCayHand(nineDiamondsHand).points, 8);
  assert.ok(compareBaCayHands(aceHeartsHand, nineDiamondsHand) > 0);
  assert.ok(compareBaCayCards(nineDiamonds, nineHearts) > 0);
  assert.ok(compareBaCayCards(aceDiamonds, aceHearts) > 0);
  assert.ok(compareBaCayCards(aceHearts, aceClubs) > 0);
  assert.ok(compareBaCayCards(aceClubs, aceSpades) > 0);

  const ranked = createDeck36()
    .slice()
    .sort((left, right) => compareBaCayCards(right, left));
  assert.equal(ranked[0]?.code, "ad");
  assert.equal(ranked[1]?.code, "ah");
  assert.equal(ranked[2]?.code, "ac");
  assert.equal(ranked[3]?.code, "as");
  assert.equal(ranked[4]?.code, "9d");
});

test("same points break ties by strongest card, then the next cards", () => {
  const withAceDiamonds = hand(
    card("A", "diamonds"),
    card("3", "spades"),
    card("4", "clubs")
  );
  const withAceSpades = hand(
    card("9", "diamonds"),
    card("8", "hearts"),
    card("A", "spades")
  );
  assert.equal(scoreBaCayHand(withAceDiamonds).points, 8);
  assert.equal(scoreBaCayHand(withAceSpades).points, 8);
  assert.ok(compareBaCayHands(withAceDiamonds, withAceSpades) > 0);

  const nineDiamonds = hand(card("9", "diamonds"), card("2", "hearts"), card("7", "spades"));
  const nineHearts = hand(card("9", "hearts"), card("6", "diamonds"), card("3", "clubs"));
  assert.equal(scoreBaCayHand(nineDiamonds).points, 8);
  assert.equal(scoreBaCayHand(nineHearts).points, 8);
  assert.ok(compareBaCayHands(nineDiamonds, nineHearts) > 0);

  const bothNineDiamondsLeft = hand(
    card("9", "diamonds"),
    card("8", "hearts"),
    card("A", "spades")
  );
  const bothNineDiamondsRight = hand(
    card("9", "diamonds"),
    card("8", "clubs"),
    card("A", "hearts")
  );
  assert.equal(scoreBaCayHand(bothNineDiamondsLeft).points, 8);
  assert.equal(scoreBaCayHand(bothNineDiamondsRight).points, 8);
  // Strongest cards: A hearts > A spades, so the right hand wins.
  assert.ok(compareBaCayHands(bothNineDiamondsRight, bothNineDiamondsLeft) > 0);

  const secondCardLeft = hand(card("8", "diamonds"), card("7", "hearts"), card("3", "clubs"));
  const secondCardRight = hand(card("8", "diamonds"), card("6", "spades"), card("4", "hearts"));
  assert.equal(scoreBaCayHand(secondCardLeft).points, 8);
  assert.equal(scoreBaCayHand(secondCardRight).points, 8);
  assert.ok(compareBaCayHands(secondCardLeft, secondCardRight) > 0);
});

test("same 9 points: A Rô wins, and 9 Rô beats 9 Cơ", () => {
  const aceDiamonds = hand(card("A", "diamonds"), card("3", "clubs"), card("5", "spades"));
  const otherNine = hand(card("9", "hearts"), card("8", "clubs"), card("2", "spades"));
  assert.equal(scoreBaCayHand(aceDiamonds).points, 9);
  assert.equal(scoreBaCayHand(otherNine).points, 9);
  assert.ok(compareBaCayHands(aceDiamonds, otherNine) > 0);

  const nineDiamonds = hand(card("9", "diamonds"), card("4", "clubs"), card("6", "spades"));
  const nineHearts = hand(card("9", "hearts"), card("4", "diamonds"), card("6", "clubs"));
  assert.equal(scoreBaCayHand(nineDiamonds).points, 9);
  assert.equal(scoreBaCayHand(nineHearts).points, 9);
  assert.ok(compareBaCayHands(nineDiamonds, nineHearts) > 0);
});

test("both 10 points still compare the strongest card", () => {
  const aceDiamonds = hand(card("A", "diamonds"), card("4", "clubs"), card("5", "spades"));
  const aceHearts = hand(card("A", "hearts"), card("2", "diamonds"), card("7", "clubs"));
  assert.equal(scoreBaCayHand(aceDiamonds).points, 10);
  assert.equal(scoreBaCayHand(aceHearts).points, 10);
  assert.ok(compareBaCayHands(aceDiamonds, aceHearts) > 0);
});

test("Sáp beats every non-Sáp hand, including 10 points, and ranks AAA down to 222", () => {
  const sapAces = hand(card("A", "diamonds"), card("A", "hearts"), card("A", "clubs"));
  const sapNines = hand(card("9", "diamonds"), card("9", "hearts"), card("9", "clubs"));
  const sapTwos = hand(card("2", "diamonds"), card("2", "hearts"), card("2", "clubs"));
  const tenPoints = hand(card("9", "spades"), card("8", "hearts"), card("3", "clubs"));
  assert.equal(scoreBaCayHand(tenPoints).points, 10);
  assert.ok(compareBaCayHands(sapTwos, tenPoints) > 0);
  assert.ok(compareBaCayHands(sapAces, sapNines) > 0);
  assert.ok(compareBaCayHands(sapNines, sapTwos) > 0);
});

test("identical rank and suit sequences tie; card order does not change the result", () => {
  const left = hand(card("A", "diamonds"), card("3", "spades"), card("4", "clubs"));
  const right = hand(card("4", "clubs"), card("A", "diamonds"), card("3", "spades"));
  assert.equal(compareBaCayHands(left, right), 0);
});

test("rejects hands that are not three unique A–9 cards", () => {
  assert.throws(
    () => scoreBaCayHand(hand(card("A", "diamonds"), card("2", "clubs"))),
    BaCayScoreError
  );
  assert.throws(
    () =>
      scoreBaCayHand(
        hand(card("A", "diamonds"), card("A", "diamonds"), card("3", "clubs"))
      ),
    /repeat/
  );
  assert.throws(
    () =>
      scoreBaCayHand([
        { rank: "K", suit: "spades", code: "ks" },
        card("2", "clubs"),
        card("3", "hearts")
      ]),
    /A–9/
  );
  assert.throws(
    () =>
      scoreBaCayHand([
        { rank: "10", suit: "hearts", code: "10h" },
        card("2", "clubs"),
        card("3", "hearts")
      ]),
    /A–9/
  );
});
