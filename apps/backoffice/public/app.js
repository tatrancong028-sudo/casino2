const GAMES = [
  { code: "tai-xiu", name: "Tài Xỉu" },
  { code: "slot", name: "Slot" },
  { code: "baccarat", name: "Baccarat" },
  { code: "poker", name: "Poker" },
  { code: "tien-len", name: "Tiến Lên" },
  { code: "ba-cay", name: "Ba Cây" },
  { code: "xoc-dia", name: "Xóc Đĩa" },
  { code: "lo-de", name: "Lô Đề" },
  { code: "bau-cua", name: "Bầu Cua" }
];

const WRITE_ROLES = new Set(["SUPER_ADMIN", "OPERATOR"]);

const state = {
  token: sessionStorage.getItem("bo.token") ?? "",
  userId: sessionStorage.getItem("bo.userId") ?? "",
  actor: null,
  games: [],
  selected: "tai-xiu",
  versions: []
};

const loginView = document.getElementById("login-view");
const appView = document.getElementById("app-view");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const banner = document.getElementById("banner");
const gameList = document.getElementById("game-list");
const configForm = document.getElementById("config-form");
const versionsPanel = document.getElementById("versions-panel");

function canWrite() {
  return Boolean(state.actor && WRITE_ROLES.has(state.actor.role));
}

function gameName(code) {
  return GAMES.find((game) => game.code === code)?.name ?? code;
}

function showBanner(message, isError = false) {
  banner.hidden = !message;
  banner.textContent = message ?? "";
  banner.classList.toggle("is-error", Boolean(isError));
}

async function api(path, options = {}) {
  const headers = {
    authorization: `Bearer ${state.token}`,
    "x-admin-user-id": state.userId,
    ...(options.body ? { "content-type": "application/json" } : {}),
    ...options.headers
  };
  const response = await fetch(path, { ...options, headers });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const error = new Error(body.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function draftOf(game) {
  return game.pending ?? game;
}

function formatXu(value) {
  return `${Number(value).toLocaleString("vi-VN")} xu`;
}

function rewardLabel(bps) {
  const ratio = Number(bps) / 10_000;
  return `${bps} bps (${ratio.toLocaleString("vi-VN")} : 1)`;
}

function renderGameList() {
  gameList.innerHTML = "";
  for (const game of state.games) {
    const draft = draftOf(game);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `game-chip${game.gameCode === state.selected ? " is-active" : ""}`;
    button.dataset.code = game.gameCode;
    const flags = [];
    if (!draft.enabled) flags.push("tắt");
    if (draft.maintenance) flags.push("bảo trì");
    if (game.pendingVersion) flags.push(`chờ v${game.pendingVersion}`);
    button.innerHTML = `<span>${gameName(game.gameCode)}</span><small>${flags.join(" · ") || "đang chạy"} · ${draft.limits.minStakeXu}–${draft.limits.maxStakeXu}</small>`;
    button.addEventListener("click", () => {
      state.selected = game.gameCode;
      renderGameList();
      void loadSelected();
    });
    gameList.appendChild(button);
  }
}

function fillForm(game) {
  const draft = draftOf(game);
  document.getElementById("game-title").textContent = gameName(game.gameCode);
  document.getElementById("game-status").textContent =
    `Mã ${game.gameCode}. Bản publish v${game.publishedVersion ?? "—"}. Đơn vị xu ảo.`;
  const pills = document.getElementById("game-pills");
  pills.innerHTML = "";
  const addPill = (text, cls) => {
    const span = document.createElement("span");
    span.className = `pill ${cls}`;
    span.textContent = text;
    pills.appendChild(span);
  };
  addPill(draft.enabled ? "Đang bật" : "Đang tắt", draft.enabled ? "pill--ok" : "pill--off");
  if (draft.maintenance) addPill("Bảo trì", "pill--warn");
  if (game.pendingVersion) addPill(`Chờ hot-reload v${game.pendingVersion}`, "pill--pending");

  document.getElementById("enabled").checked = Boolean(draft.enabled);
  document.getElementById("maintenance").checked = Boolean(draft.maintenance);
  document.getElementById("min-stake").value = String(draft.limits.minStakeXu);
  document.getElementById("max-stake").value = String(draft.limits.maxStakeXu);
  document.getElementById("reward-bps").value = String(draft.payouts.rewardBps);
  document.getElementById("fee-bps").value = String(draft.fees.feeBps);
  document.getElementById("payout-hint").textContent =
    `${rewardLabel(draft.payouts.rewardBps)}. Phí ${draft.fees.feeBps} bps. Chỉ xu ảo, không phải tiền thật.`;

  const published = game.published ?? game;
  document.getElementById("compare").innerHTML = `
    <article>
      <h3>Đang chạy (đã publish)</h3>
      <p class="mono">${published.enabled ? "bật" : "tắt"} · ${published.maintenance ? "bảo trì" : "mở"} · ${formatXu(published.limits.minStakeXu)}–${formatXu(published.limits.maxStakeXu)}</p>
      <p class="mono">Thưởng ${published.payouts.rewardBps} bps · phí ${published.fees.feeBps} bps</p>
    </article>
    <article>
      <h3>Bản chờ xem lại</h3>
      <p class="mono">${game.pending ? `v${game.pending.version} · ${game.pending.enabled ? "bật" : "tắt"} · ${game.pending.maintenance ? "bảo trì" : "mở"}` : "Không có bản chờ"}</p>
      <p class="mono">${game.pending ? `Thưởng ${game.pending.payouts.rewardBps} bps · ${formatXu(game.pending.limits.minStakeXu)}–${formatXu(game.pending.limits.maxStakeXu)}` : "Hot-reload sẽ publish lại bản hiện tại nếu cần."}</p>
    </article>
  `;

  const writable = canWrite();
  for (const field of configForm.querySelectorAll("input, button")) {
    field.disabled = !writable;
  }
  document.getElementById("rollback-btn").disabled = !writable || !game.pendingVersion;
  configForm.hidden = false;
}

function renderVersions() {
  const rows = document.getElementById("version-rows");
  rows.innerHTML = "";
  for (const version of state.versions) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="mono">${version.version}</td>
      <td>${version.status}</td>
      <td>${version.enabled ? "bật" : "tắt"}</td>
      <td>${version.maintenance ? "có" : "không"}</td>
      <td class="mono">${version.limits.minStakeXu}–${version.limits.maxStakeXu}</td>
      <td class="mono">${version.payouts.rewardBps}</td>
      <td class="mono">${version.fees.feeBps}</td>
      <td></td>
    `;
    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "ghost";
    restore.textContent = "Khôi phục";
    restore.disabled = !canWrite();
    restore.addEventListener("click", () => {
      void restoreVersion(version.version);
    });
    tr.lastElementChild.appendChild(restore);
    rows.appendChild(tr);
  }
  versionsPanel.hidden = false;
}

async function refreshGames() {
  const body = await api("/admin/games");
  state.games = body.games;
  renderGameList();
}

async function loadSelected() {
  const game = await api(`/admin/games/${state.selected}`);
  const index = state.games.findIndex((item) => item.gameCode === game.gameCode);
  if (index >= 0) state.games[index] = game;
  else state.games.push(game);
  fillForm(game);
  const versions = await api(`/admin/games/${state.selected}/versions`);
  state.versions = versions.versions;
  renderVersions();
  renderGameList();
}

async function restoreVersion(version) {
  try {
    await api(`/admin/games/${state.selected}/rollback`, {
      method: "POST",
      body: JSON.stringify({ version, reason: `restore v${version} from backoffice` })
    });
    showBanner(`Đã tạo bản chờ từ phiên bản ${version}. Chưa hot-reload.`);
    await refreshGames();
    await loadSelected();
  } catch (error) {
    showBanner(error.message, true);
  }
}

async function enterApp() {
  state.actor = await api("/admin/me");
  document.getElementById("actor-line").textContent = `${state.actor.role} · ${state.actor.userId}`;
  loginView.hidden = true;
  appView.hidden = false;
  if (!canWrite()) {
    showBanner("Vai này chỉ đọc cấu hình. SUPER_ADMIN và OPERATOR mới được ghi.");
  }
  await refreshGames();
  await loadSelected();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.hidden = true;
  state.token = document.getElementById("token").value.trim();
  state.userId = document.getElementById("user-id").value.trim();
  try {
    await enterApp();
    sessionStorage.setItem("bo.token", state.token);
    sessionStorage.setItem("bo.userId", state.userId);
  } catch (error) {
    loginError.hidden = false;
    loginError.textContent = error.message;
  }
});

document.getElementById("logout").addEventListener("click", () => {
  sessionStorage.removeItem("bo.token");
  sessionStorage.removeItem("bo.userId");
  state.token = "";
  state.userId = "";
  state.actor = null;
  appView.hidden = true;
  loginView.hidden = false;
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("is-active", item === tab));
    const events = tab.dataset.tab === "events";
    document.getElementById("games-panel").hidden = events;
    document.getElementById("events-panel").hidden = !events;
    if (events) showBanner("");
  });
});

configForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!canWrite()) return;
  const payload = {
    enabled: document.getElementById("enabled").checked,
    maintenance: document.getElementById("maintenance").checked,
    limits: {
      minStakeXu: Number(document.getElementById("min-stake").value),
      maxStakeXu: Number(document.getElementById("max-stake").value)
    },
    payouts: { rewardBps: Number(document.getElementById("reward-bps").value) },
    fees: { feeBps: Number(document.getElementById("fee-bps").value) },
    unit: "xu"
  };
  try {
    await api(`/admin/games/${state.selected}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    });
    showBanner(`Đã lưu phiên bản chờ cho ${gameName(state.selected)}. Xem lại rồi hot-reload.`);
    await refreshGames();
    await loadSelected();
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("rollback-btn").addEventListener("click", async () => {
  try {
    await api(`/admin/games/${state.selected}/rollback`, {
      method: "POST",
      body: JSON.stringify({ reason: "rollback pending from backoffice" })
    });
    showBanner("Đã rollback bản chờ. Redis chưa đổi.");
    await refreshGames();
    await loadSelected();
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("reload-btn").addEventListener("click", async () => {
  try {
    await api(`/admin/games/${state.selected}/reload`, { method: "POST" });
    showBanner(`Đã hot-reload ${gameName(state.selected)} lên Redis.`);
    await refreshGames();
    await loadSelected();
  } catch (error) {
    showBanner(error.message, true);
  }
});

if (state.token && state.userId) {
  enterApp().catch(() => {
    sessionStorage.removeItem("bo.token");
    sessionStorage.removeItem("bo.userId");
  });
}
