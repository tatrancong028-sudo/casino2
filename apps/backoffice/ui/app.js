const TOKEN_KEY = "casino.admin.token";
const USER_KEY = "casino.admin.userId";

const state = {
  token: sessionStorage.getItem(TOKEN_KEY) || "",
  userId: sessionStorage.getItem(USER_KEY) || "",
  me: null,
  selected: null
};

const loginView = document.getElementById("login-view");
const appView = document.getElementById("app-view");
const sessionBox = document.getElementById("session-box");
const sessionRole = document.getElementById("session-role");

function headers() {
  return {
    authorization: `Bearer ${state.token}`,
    "content-type": "application/json",
    "x-admin-user-id": state.userId
  };
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...headers(), ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function showBanner(el, message, kind) {
  el.hidden = !message;
  el.textContent = message || "";
  el.className = `banner ${kind === "ok" ? "banner-ok" : "banner-error"}`;
}

function setLoggedIn(loggedIn) {
  loginView.hidden = loggedIn;
  appView.hidden = !loggedIn;
  sessionBox.hidden = !loggedIn;
}

function canLock() {
  return state.me && (state.me.role === "SUPER_ADMIN" || state.me.role === "CSKH");
}

function formatXu(value) {
  if (value === null || value === undefined || value === "") return "—";
  return `${value} xu`;
}

function statusClass(status) {
  return `status-pill status-${status || "active"}`;
}

async function boot() {
  if (!state.token || !state.userId) {
    setLoggedIn(false);
    return;
  }
  try {
    state.me = await api("/admin/me");
    sessionRole.textContent = `${state.me.role} · ${state.me.userId}`;
    setLoggedIn(true);
  } catch {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    state.token = "";
    state.userId = "";
    setLoggedIn(false);
  }
}

document.getElementById("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorEl = document.getElementById("login-error");
  const submit = document.getElementById("login-submit");
  state.userId = document.getElementById("admin-user-id").value.trim();
  state.token = document.getElementById("admin-token").value;
  submit.disabled = true;
  showBanner(errorEl, "", "error");
  try {
    state.me = await api("/admin/me");
    sessionStorage.setItem(TOKEN_KEY, state.token);
    sessionStorage.setItem(USER_KEY, state.userId);
    sessionRole.textContent = `${state.me.role} · ${state.me.userId}`;
    setLoggedIn(true);
  } catch (error) {
    showBanner(errorEl, error.message, "error");
  } finally {
    submit.disabled = false;
  }
});

document.getElementById("logout-btn").addEventListener("click", () => {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  state.token = "";
  state.userId = "";
  state.me = null;
  setLoggedIn(false);
});

function searchParams() {
  const params = new URLSearchParams();
  const fields = [
    ["id", "search-id"],
    ["username", "search-username"],
    ["ip", "search-ip"],
    ["status", "filter-status"],
    ["createdFrom", "filter-created-from"],
    ["createdTo", "filter-created-to"],
    ["minAvailable", "filter-min-available"],
    ["maxAvailable", "filter-max-available"]
  ];
  for (const [key, id] of fields) {
    const value = document.getElementById(id).value.trim();
    if (!value) continue;
    if (key === "createdTo") {
      params.set(key, `${value}T23:59:59.999Z`);
    } else if (key === "createdFrom") {
      params.set(key, `${value}T00:00:00.000Z`);
    } else {
      params.set(key, value);
    }
  }
  return params;
}

function renderResults(players) {
  const tableWrap = document.getElementById("results-table-wrap");
  const cards = document.getElementById("results-cards");
  const empty = document.getElementById("results-empty");
  const body = document.getElementById("results-body");
  const count = document.getElementById("results-count");
  body.innerHTML = "";
  cards.innerHTML = "";
  count.textContent = `${players.length} người chơi`;
  if (players.length === 0) {
    tableWrap.hidden = true;
    cards.hidden = true;
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  tableWrap.hidden = false;
  cards.hidden = false;
  for (const player of players) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(player.username)}</td>
      <td class="mono">${escapeHtml(player.id)}</td>
      <td><span class="${statusClass(player.status)}">${escapeHtml(player.status)}</span></td>
      <td class="mono">${escapeHtml(formatXu(player.wallet?.available))}</td>
      <td class="mono">${escapeHtml(formatXu(player.wallet?.locked))}</td>
      <td class="mono">${escapeHtml((player.lastIps || []).join(", ") || "—")}</td>
      <td><button type="button" class="btn btn-ghost" data-open="${escapeHtml(player.id)}">Chi tiết</button></td>
    `;
    body.appendChild(row);

    const card = document.createElement("article");
    card.className = "player-card";
    card.innerHTML = `
      <h3>${escapeHtml(player.username)}</h3>
      <p class="mono">${escapeHtml(player.id)}</p>
      <p><span class="${statusClass(player.status)}">${escapeHtml(player.status)}</span></p>
      <p>Khả dụng: <span class="mono">${escapeHtml(formatXu(player.wallet?.available))}</span></p>
      <p>Khóa: <span class="mono">${escapeHtml(formatXu(player.wallet?.locked))}</span></p>
      <p>IP: <span class="mono">${escapeHtml((player.lastIps || []).join(", ") || "—")}</span></p>
      <button type="button" class="btn btn-primary" data-open="${escapeHtml(player.id)}">Xem sổ cái và lịch sử</button>
    `;
    cards.appendChild(card);
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

document.getElementById("search-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorEl = document.getElementById("search-error");
  const submit = document.getElementById("search-submit");
  submit.disabled = true;
  showBanner(errorEl, "", "error");
  try {
    const params = searchParams();
    const result = await api(`/admin/players?${params.toString()}`);
    renderResults(result.players || []);
  } catch (error) {
    showBanner(errorEl, error.message, "error");
  } finally {
    submit.disabled = false;
  }
});

document.getElementById("search-reset").addEventListener("click", () => {
  document.getElementById("search-form").reset();
  document.getElementById("results-body").innerHTML = "";
  document.getElementById("results-cards").innerHTML = "";
  document.getElementById("results-table-wrap").hidden = true;
  document.getElementById("results-cards").hidden = true;
  document.getElementById("results-empty").hidden = true;
  document.getElementById("results-count").textContent = "Chưa tìm kiếm";
  document.getElementById("detail-card").hidden = true;
});

document.getElementById("results-card").addEventListener("click", (event) => {
  const button = event.target.closest("[data-open]");
  if (!button) return;
  void openDetail(button.getAttribute("data-open"));
});

document.getElementById("detail-close").addEventListener("click", () => {
  document.getElementById("detail-card").hidden = true;
  state.selected = null;
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => {
      item.classList.toggle("is-active", item === tab);
      item.setAttribute("aria-selected", item === tab ? "true" : "false");
    });
    const name = tab.getAttribute("data-tab");
    document.getElementById("ledger-panel").hidden = name !== "ledger";
    document.getElementById("history-panel").hidden = name !== "history";
  });
});

async function openDetail(playerId) {
  const card = document.getElementById("detail-card");
  card.hidden = false;
  const player = await api(`/admin/players/${playerId}`);
  state.selected = player;
  const fields = document.getElementById("detail-fields");
  fields.innerHTML = `
    <div><dt>Username</dt><dd>${escapeHtml(player.username)}</dd></div>
    <div><dt>Tên hiển thị</dt><dd>${escapeHtml(player.displayName)}</dd></div>
    <div><dt>ID</dt><dd class="mono">${escapeHtml(player.id)}</dd></div>
    <div><dt>Trạng thái</dt><dd><span class="${statusClass(player.status)}">${escapeHtml(player.status)}</span></dd></div>
    <div><dt>Email</dt><dd>${escapeHtml(player.email || "—")}</dd></div>
    <div><dt>Điện thoại</dt><dd>${escapeHtml(player.phone || "—")}</dd></div>
    <div><dt>Xu khả dụng</dt><dd class="mono">${escapeHtml(formatXu(player.wallet?.available))}</dd></div>
    <div><dt>Xu khóa</dt><dd class="mono">${escapeHtml(formatXu(player.wallet?.locked))}</dd></div>
    <div><dt>IP đã thấy</dt><dd class="mono">${escapeHtml((player.lastIps || []).join(", ") || "—")}</dd></div>
    <div><dt>Tạo lúc</dt><dd>${escapeHtml(player.createdAt)}</dd></div>
  `;
  const lockBox = document.getElementById("lock-box");
  lockBox.hidden = !canLock();
  document.getElementById("lock-btn").disabled = player.status !== "active";
  document.getElementById("unlock-btn").disabled = player.status !== "locked";
  showBanner(document.getElementById("lock-status"), "", "ok");
  await Promise.all([loadLedger(playerId), loadHistory(playerId)]);
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadLedger(playerId) {
  const ledger = await api(`/admin/players/${playerId}/ledger`);
  const wallet = document.getElementById("ledger-wallet");
  const empty = document.getElementById("ledger-empty");
  const list = document.getElementById("ledger-list");
  wallet.textContent = ledger.wallet
    ? `Ví xu ảo · khả dụng ${ledger.wallet.available} · khóa ${ledger.wallet.locked}`
    : "Người chơi chưa có ví xu.";
  list.innerHTML = "";
  if (!ledger.journals || ledger.journals.length === 0) {
    empty.hidden = false;
    empty.textContent = ledger.note || "Chưa có bút toán sổ cái.";
    return;
  }
  empty.hidden = true;
  for (const journal of ledger.journals) {
    const block = document.createElement("article");
    block.className = "journal";
    const rows = (journal.entries || [])
      .map(
        (entry) => `<tr>
          <td>${escapeHtml(entry.accountType)}</td>
          <td>${escapeHtml(entry.side)}</td>
          <td class="mono">${escapeHtml(entry.amount)} xu</td>
        </tr>`
      )
      .join("");
    block.innerHTML = `
      <h3>${escapeHtml(journal.operation)}</h3>
      <p class="journal-id">${escapeHtml(journal.journalId)}</p>
      <p class="muted">${escapeHtml(journal.createdAt)} · ${escapeHtml(journal.businessRef)}</p>
      <table class="entry-table">
        <thead><tr><th>Tài khoản</th><th>Bên</th><th>Số xu</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    list.appendChild(block);
  }
}

async function loadHistory(playerId) {
  const history = await api(`/admin/players/${playerId}/history`);
  const empty = document.getElementById("history-empty");
  const list = document.getElementById("history-list");
  list.innerHTML = "";
  if (!history.rounds || history.rounds.length === 0) {
    empty.hidden = false;
    empty.id = "history-empty";
    empty.textContent =
      history.note ||
      "Chưa có ván bài. Engine chưa ghi hand_history; màn hình hiện trạng thái trống từ API thật.";
    empty.setAttribute("data-empty-history", "true");
    return;
  }
  empty.hidden = true;
  empty.removeAttribute("data-empty-history");
  for (const round of history.rounds) {
    const block = document.createElement("article");
    block.className = "round";
    block.innerHTML = `
      <h3>${escapeHtml(round.gameCode)} · ${escapeHtml(round.status)}</h3>
      <p class="mono">${escapeHtml(round.handId)}</p>
      <p>Cược <span class="mono">${escapeHtml(round.stakeAmount)} xu</span> · Trả <span class="mono">${escapeHtml(round.payoutAmount)} xu</span></p>
      <p class="muted">${escapeHtml(round.startedAt)}</p>
    `;
    list.appendChild(block);
  }
}

async function mutateLock(kind) {
  if (!state.selected) return;
  const reason = document.getElementById("lock-reason").value.trim();
  const statusEl = document.getElementById("lock-status");
  try {
    const player = await api(`/admin/players/${state.selected.id}/${kind}`, {
      method: "POST",
      body: JSON.stringify({ reason })
    });
    showBanner(statusEl, kind === "lock" ? "Đã khóa tài khoản." : "Đã mở khóa tài khoản.", "ok");
    await openDetail(player.id);
    document.getElementById("search-form").requestSubmit();
  } catch (error) {
    showBanner(statusEl, error.message, "error");
  }
}

document.getElementById("lock-btn").addEventListener("click", () => mutateLock("lock"));
document.getElementById("unlock-btn").addEventListener("click", () => mutateLock("unlock"));

void boot();
