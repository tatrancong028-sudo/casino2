import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { GAME_CODES } from "@casino/shared/games";
import { LOBBY_EVENTS, LOBBY_GAMES, assertNineGames } from "../src/catalog.js";
import { filterFavoriteGames, readFavorites, toggleFavorite, writeFavorites } from "../src/favorites.js";
import {
  gameOnlineLabel,
  headerOnlineLabel,
  loadingOnlineState,
  parseLobbyStats,
  readyOnlineState,
  unavailableOnlineState
} from "../src/online.js";
import { sessionFromAuthResponse } from "../src/session.js";
import { createLobbyServer } from "../src/server.js";

describe("CORE-T35 lobby catalog and online state", () => {
  test("lists all 9 games with table stakes and event banners", () => {
    assertNineGames();
    assert.equal(LOBBY_GAMES.length, 9);
    assert.deepEqual(
      LOBBY_GAMES.map((game) => game.id).sort(),
      [...GAME_CODES].sort()
    );
    for (const game of LOBBY_GAMES) {
      assert.ok(game.stakes.length >= 1, game.id);
      assert.ok(game.stakes.every((row) => row.min > 0 && row.max >= row.min));
    }
    assert.ok(LOBBY_EVENTS.length >= 1);
    assert.ok(LOBBY_EVENTS.every((event) => event.title && event.body && !/nạp tiền thật/i.test(event.body)));
  });

  test("filters favorite games without inventing extra titles", () => {
    const store = new Map<string, string>();
    const memory = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      }
    };
    let favorites = readFavorites(memory);
    assert.deepEqual(favorites, []);
    favorites = toggleFavorite(favorites, "tai-xiu");
    favorites = toggleFavorite(favorites, "slot");
    writeFavorites(memory, favorites);
    assert.deepEqual(readFavorites(memory), ["tai-xiu", "slot"]);
    const visible = filterFavoriteGames(LOBBY_GAMES, favorites);
    assert.deepEqual(
      visible.map((game) => game.id),
      ["tai-xiu", "slot"]
    );
    favorites = toggleFavorite(favorites, "tai-xiu");
    assert.deepEqual(
      filterFavoriteGames(LOBBY_GAMES, favorites).map((game) => game.id),
      ["slot"]
    );
  });

  test("does not invent player counts when the gateway has not supplied them", () => {
    const loading = loadingOnlineState();
    assert.equal(loading.status, "loading");
    assert.equal(loading.online, null);
    assert.equal(headerOnlineLabel(loading), "Đang tải số người online…");
    assert.equal(gameOnlineLabel(loading, "tai-xiu"), "Đang tải");

    const missing = unavailableOnlineState("Gateway chưa gửi số người online");
    assert.equal(missing.online, null);
    assert.equal(gameOnlineLabel(missing, "slot"), "Chưa có số liệu");
    assert.equal(parseLobbyStats({ online: "2418" }), null);
    assert.equal(parseLobbyStats({ online: -1 }), null);
    assert.equal(parseLobbyStats(null), null);

    const stats = parseLobbyStats({
      connectionId: "c1",
      lobby: { online: 2, connections: 2, games: { "tai-xiu": 1, slot: 0 } }
    });
    assert.ok(stats);
    const ready = readyOnlineState(stats);
    assert.equal(ready.status, "ready");
    assert.equal(ready.online, 2);
    assert.equal(ready.games["tai-xiu"], 1);
    assert.equal(ready.games.poker, 0);
    assert.equal(headerOnlineLabel(ready), "2 đang online");
    assert.equal(gameOnlineLabel(ready, "tai-xiu"), "1 online");
  });

  test("reads a login session from the auth API payload", () => {
    const session = sessionFromAuthResponse({
      accessToken: "token-1",
      refreshToken: "refresh-1",
      user: { username: "sanh1" },
      wallet: { available: "1000" }
    });
    assert.equal(session?.username, "sanh1");
    assert.equal(session?.availableXu, "1000");
    assert.equal(sessionFromAuthResponse({}), null);
  });
});

describe("CORE-T35 lobby server", () => {
  const server = createLobbyServer();

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  test("serves the lobby shell with 9 games, favorites, banner, and stakes", async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("lobby address missing");
    const origin = `http://127.0.0.1:${address.port}`;

    const page = await fetch(`${origin}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Yêu thích/);
    assert.match(html, /Sự kiện/);
    assert.match(html, /id="banner-next"/);
    assert.match(html, /Mức bàn/);
    assert.match(html, /@casino\/ws-sdk/);
    assert.match(html, /Đăng nhập để xem số người online/);

    const health = await fetch(`${origin}/health`);
    assert.equal(health.status, 200);
    const config = await fetch(`${origin}/config.json`);
    assert.equal(config.status, 200);
    const body = (await config.json()) as { wsUrl?: string };
    assert.match(body.wsUrl ?? "", /^ws/);
  });
});
