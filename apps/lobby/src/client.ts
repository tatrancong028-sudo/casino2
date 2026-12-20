import { createWsClient, WS_EVENTS, type WsClient } from "@casino/ws-sdk";
import type { GameCode } from "@casino/shared/games";
import {
  LOBBY_EVENTS,
  LOBBY_GAMES,
  formatXu,
  gameById,
  stakeLabel,
  type LobbyGame
} from "./catalog.js";
import { filterFavoriteGames, readFavorites, toggleFavorite, writeFavorites } from "./favorites.js";
import {
  gameOnlineLabel,
  headerOnlineLabel,
  loadingOnlineState,
  parseLobbyStats,
  readyOnlineState,
  unavailableOnlineState,
  type LobbyOnlineState
} from "./online.js";
import { clearSession, readSession, sessionFromAuthResponse, writeSession } from "./session.js";

type FilterId = "all" | "favorites" | LobbyGame["group"];

const GROUP_ORDER: LobbyGame["group"][] = ["bai", "mini", "slot", "lode"];

let filter: FilterId = "all";
let favorites = readFavorites(localStorage);
let session = readSession(localStorage);
let onlineState: LobbyOnlineState = unavailableOnlineState("Đăng nhập để xem số người online");
let bannerIndex = 0;
let sdk: WsClient | undefined;
let statsTimer: number | undefined;

const els = {
  online: document.getElementById("online-count")!,
  wallet: document.getElementById("wallet-available")!,
  walletWrap: document.getElementById("wallet")!,
  authPanel: document.getElementById("auth-panel")!,
  authStatus: document.getElementById("auth-status")!,
  loginForm: document.getElementById("login-form") as HTMLFormElement,
  registerForm: document.getElementById("register-form") as HTMLFormElement,
  logout: document.getElementById("logout") as HTMLButtonElement,
  bannerTitle: document.getElementById("banner-title")!,
  bannerBody: document.getElementById("banner-body")!,
  bannerIndex: document.getElementById("banner-index")!,
  jackpotStatus: document.getElementById("jackpot-status")!,
  emptyFavorites: document.getElementById("empty-favorites")!,
  dialog: document.getElementById("tables-dialog") as HTMLDialogElement,
  tablesTitle: document.getElementById("tables-title")!,
  tablesLead: document.getElementById("tables-lead")!,
  tablesOnline: document.getElementById("tables-online")!,
  tablesList: document.getElementById("tables-list")!
};

function visualMarkup(game: LobbyGame): string {
  if (game.visual === "cards" && game.cards) {
    return `<div class="art art--cards">${game.cards
      .map((code) => `<img src="/design/assets/cards/${code}.svg" alt="">`)
      .join("")}</div>`;
  }
  if (game.visual === "dice" && game.dice) {
    return `<div class="art art--dice" aria-hidden="true">${game.dice.map((face) => `<span>${face}</span>`).join("")}</div>`;
  }
  if (game.visual === "discs") {
    return `<div class="art art--discs" aria-hidden="true"><span class="is-red"></span><span></span><span class="is-red"></span><span></span></div>`;
  }
  if (game.visual === "mascots") {
    const icons = ["bau", "cua", "tom", "ca", "ga", "nai"];
    return `<div class="art art--mascots">${icons
      .map((name) => `<img src="/design/assets/mascots/${name}.svg" alt="">`)
      .join("")}</div>`;
  }
  if (game.visual === "slot") {
    return `<div class="art art--slot" aria-hidden="true"><span>7</span><span>★</span><span>7</span></div>`;
  }
  return `<div class="art art--lotto" aria-hidden="true"><span>27</span><span>68</span><span>09</span></div>`;
}

function cardMarkup(game: LobbyGame): string {
  const chips = game.stakes.map((row) => `<li>${row.name}</li>`).join("");
  const pressed = favorites.includes(game.id);
  return `
    <article class="game" data-game="${game.id}" data-group="${game.group}">
      <div class="game__art">${visualMarkup(game)}</div>
      <div class="game__body">
        <div class="game__title">
          <h2>${game.name}</h2>
          <button type="button" class="fav" data-fav="${game.id}" aria-pressed="${pressed}" aria-label="${pressed ? "Bỏ yêu thích" : "Đánh dấu yêu thích"} ${game.name}">
            ${pressed ? "★" : "☆"}
          </button>
        </div>
        <p class="game__online" data-online-game="${game.id}">${gameOnlineLabel(onlineState, game.id)}</p>
        <p class="game__blurb">${game.blurb}</p>
        <p class="game__stakes-label">Mức bàn</p>
        <p class="game__stakes mono">${stakeLabel(game)}</p>
        <ul class="game__chips">${chips}</ul>
        <button type="button" class="primary" data-open="${game.id}">Xem mức bàn</button>
      </div>
    </article>
  `;
}

function visibleGames(): LobbyGame[] {
  if (filter === "favorites") return filterFavoriteGames(LOBBY_GAMES, favorites);
  if (filter === "all") return [...LOBBY_GAMES];
  return LOBBY_GAMES.filter((game) => game.group === filter);
}

function renderGames() {
  const visible = visibleGames();
  els.emptyFavorites.hidden = !(filter === "favorites" && visible.length === 0);
  for (const group of GROUP_ORDER) {
    const root = document.getElementById(`grid-${group}`)!;
    const section = document.getElementById(`group-${group}`)!;
    const games = visible.filter((game) => game.group === group);
    root.innerHTML = games.map(cardMarkup).join("");
    const showGroup = filter === "all" || filter === "favorites" ? games.length > 0 : filter === group;
    section.hidden = !showGroup;
  }
}

function renderOnline() {
  els.online.textContent = headerOnlineLabel(onlineState);
  els.online.dataset.status = onlineState.status;
  document.querySelectorAll<HTMLElement>("[data-online-game]").forEach((node) => {
    const gameId = node.dataset.onlineGame as GameCode;
    node.textContent = gameOnlineLabel(onlineState, gameId);
    node.dataset.status = onlineState.status;
  });
  if (els.dialog.open) {
    const openId = els.dialog.dataset.game as GameCode | undefined;
    if (openId) els.tablesOnline.textContent = gameOnlineLabel(onlineState, openId);
  }
}

function renderBanner() {
  const event = LOBBY_EVENTS[bannerIndex] ?? LOBBY_EVENTS[0];
  els.bannerTitle.textContent = event.title;
  els.bannerBody.textContent = event.body;
  els.bannerIndex.textContent = `${bannerIndex + 1}/${LOBBY_EVENTS.length}`;
}

function renderSession() {
  const loggedIn = Boolean(session);
  els.authPanel.hidden = loggedIn;
  els.logout.hidden = !loggedIn;
  els.walletWrap.hidden = !loggedIn;
  els.wallet.textContent = session?.availableXu ? formatXu(Number(session.availableXu)) : "—";
}

function setFilter(next: FilterId) {
  filter = next;
  document.querySelectorAll<HTMLButtonElement>(".group-chip").forEach((chip) => {
    const active = chip.dataset.group === next;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
    if (active) chip.scrollIntoView({ inline: "nearest", block: "nearest" });
  });
  renderGames();
  renderOnline();
}

function openTables(gameId: string) {
  const game = gameById(gameId);
  if (!game) return;
  els.dialog.dataset.game = game.id;
  els.tablesTitle.textContent = `Mức bàn ${game.name}`;
  els.tablesLead.textContent = `${game.blurb}. Chọn mức trước khi vào bàn.`;
  els.tablesOnline.textContent = gameOnlineLabel(onlineState, game.id);
  els.tablesList.innerHTML = game.stakes
    .map(
      (row) => `
        <li>
          <div>
            <strong>${row.name}</strong>
            <p>${row.min === row.max ? `${formatXu(row.min)} xu` : `${formatXu(row.min)} – ${formatXu(row.max)} xu`}</p>
          </div>
          <button type="button" class="primary" disabled>Vào bàn</button>
        </li>`
    )
    .join("");
  els.dialog.showModal();
}

function applyStats(payload: unknown) {
  const stats = parseLobbyStats(payload);
  if (!stats) return false;
  if (statsTimer) {
    window.clearTimeout(statsTimer);
    statsTimer = undefined;
  }
  onlineState = readyOnlineState(stats);
  renderOnline();
  return true;
}

async function loadConfig(): Promise<{ wsUrl: string }> {
  const response = await fetch("/config.json");
  if (!response.ok) throw new Error("Không đọc được cấu hình sảnh");
  return (await response.json()) as { wsUrl: string };
}

function stopSdk() {
  if (statsTimer) {
    window.clearTimeout(statsTimer);
    statsTimer = undefined;
  }
  sdk?.disconnect();
  sdk = undefined;
}

async function connectLobby() {
  stopSdk();
  if (!session) {
    onlineState = unavailableOnlineState("Đăng nhập để xem số người online");
    renderOnline();
    return;
  }
  onlineState = loadingOnlineState();
  renderOnline();
  try {
    const config = await loadConfig();
    const client = createWsClient({
      url: config.wsUrl,
      token: session.accessToken
    });
    sdk = client;
    client.on(WS_EVENTS.CONNECTED, (message) => {
      if (!applyStats(message.payload)) {
        onlineState = loadingOnlineState();
        renderOnline();
      }
    });
    client.on(WS_EVENTS.LOBBY_STATS, (message) => {
      applyStats(message.payload);
    });
    client.on("error", () => {
      if (onlineState.status !== "ready") {
        onlineState = unavailableOnlineState("Gateway chưa gửi số người online");
        renderOnline();
      }
    });
    client.on("close", () => {
      if (onlineState.status === "ready") return;
      onlineState = unavailableOnlineState("Mất kết nối sảnh. Chưa có số người online.");
      renderOnline();
    });
    await client.connect();
    statsTimer = window.setTimeout(() => {
      if (onlineState.status === "loading") {
        onlineState = unavailableOnlineState("Gateway chưa gửi số người online");
        renderOnline();
      }
    }, 4000);
  } catch {
    onlineState = unavailableOnlineState("Không kết nối được WS Gateway. Chưa có số người online.");
    renderOnline();
  }
}

async function submitAuth(path: "/auth/login" | "/auth/register", body: Record<string, string>) {
  els.authStatus.textContent = "Đang gửi…";
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = (await response.json()) as { message?: string; error?: string };
  if (!response.ok) {
    els.authStatus.textContent = payload.message ?? payload.error ?? "Không đăng nhập được";
    return;
  }
  const next = sessionFromAuthResponse(payload);
  if (!next) {
    els.authStatus.textContent = "Phản hồi đăng nhập không hợp lệ";
    return;
  }
  session = next;
  writeSession(localStorage, session);
  els.authStatus.textContent = "";
  els.loginForm.reset();
  els.registerForm.reset();
  renderSession();
  await connectLobby();
}

function syncStickyOffset() {
  const topbar = document.querySelector(".topbar");
  if (topbar instanceof HTMLElement) {
    document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`);
  }
}

function bind() {
  document.querySelectorAll<HTMLButtonElement>(".group-chip").forEach((chip) => {
    chip.addEventListener("click", () => setFilter((chip.dataset.group ?? "all") as FilterId));
  });

  document.getElementById("lobby-main")!.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const fav = target.closest<HTMLButtonElement>("[data-fav]");
    if (fav?.dataset.fav) {
      favorites = toggleFavorite(favorites, fav.dataset.fav as GameCode);
      writeFavorites(localStorage, favorites);
      renderGames();
      renderOnline();
      return;
    }
    const open = target.closest<HTMLButtonElement>("[data-open]");
    if (open?.dataset.open) openTables(open.dataset.open);
  });

  document.getElementById("banner-prev")!.addEventListener("click", () => {
    bannerIndex = (bannerIndex + LOBBY_EVENTS.length - 1) % LOBBY_EVENTS.length;
    renderBanner();
  });
  document.getElementById("banner-next")!.addEventListener("click", () => {
    bannerIndex = (bannerIndex + 1) % LOBBY_EVENTS.length;
    renderBanner();
  });

  els.loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(els.loginForm);
    void submitAuth("/auth/login", {
      identifier: String(data.get("identifier") ?? ""),
      password: String(data.get("password") ?? "")
    });
  });

  els.registerForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(els.registerForm);
    const username = String(data.get("username") ?? "");
    void submitAuth("/auth/register", {
      username,
      password: String(data.get("password") ?? "")
    });
  });

  els.logout.addEventListener("click", () => {
    session = null;
    clearSession(localStorage);
    stopSdk();
    renderSession();
    onlineState = unavailableOnlineState("Đăng nhập để xem số người online");
    renderOnline();
  });

  window.addEventListener("resize", syncStickyOffset);
}

renderBanner();
renderGames();
renderSession();
renderOnline();
syncStickyOffset();
bind();
void connectLobby();

document.querySelectorAll(".group-chip").forEach((chip) => {
  const button = chip as HTMLButtonElement;
  button.setAttribute("aria-pressed", String(button.dataset.group === "all"));
});
