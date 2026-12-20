const BET_TYPES = [
  { id: "BAO_LO_2", label: "Bao lô 2", digits: 2, combo: 0, payout: 8000, nhay: true },
  { id: "BAO_LO_3", label: "Bao lô 3", digits: 3, combo: 0, payout: 70000, nhay: true },
  { id: "DE_DAU", label: "Đề đầu", digits: 2, combo: 0, payout: 7000, nhay: false },
  { id: "DE_DUOI", label: "Đề đuôi", digits: 2, combo: 0, payout: 7000, nhay: false },
  { id: "BA_CANG", label: "3 càng", digits: 3, combo: 0, payout: 70000, nhay: false },
  { id: "XIEN_2", label: "Xiên 2", digits: 2, combo: 2, payout: 1000, nhay: false },
  { id: "XIEN_3", label: "Xiên 3", digits: 2, combo: 3, payout: 4000, nhay: false },
  { id: "XIEN_4", label: "Xiên 4", digits: 2, combo: 4, payout: 10000, nhay: false },
  { id: "LO_TRUOT_4", label: "Lô trượt 4", digits: 2, combo: 4, payout: 250, nhay: false }
];

const PRODUCT_LABEL = {
  NORTH: "Miền Bắc",
  SOUTH: "Miền Nam",
  CENTRAL: "Miền Trung",
  FAST_1M: "Quay nhanh 1 phút",
  FAST_5M: "Quay nhanh 5 phút"
};

const STATIONS = {
  SOUTH: [
    ["HCM", "TP.HCM"], ["DT", "Đồng Tháp"], ["CM", "Cà Mau"], ["BTR", "Bến Tre"],
    ["VT", "Vũng Tàu"], ["BLI", "Bạc Liêu"], ["DNI", "Đồng Nai"], ["CT", "Cần Thơ"],
    ["ST", "Sóc Trăng"], ["TN", "Tây Ninh"], ["AG", "An Giang"], ["BTH", "Bình Thuận"],
    ["VL", "Vĩnh Long"], ["BD", "Bình Dương"], ["TV", "Trà Vinh"], ["LA", "Long An"],
    ["BP", "Bình Phước"], ["HG", "Hậu Giang"], ["KG", "Kiên Giang"], ["TG", "Tiền Giang"],
    ["DL", "Đà Lạt"]
  ],
  CENTRAL: [
    ["TTH", "Huế"], ["PY", "Phú Yên"], ["DLK", "Đắk Lắk"], ["QNM", "Quảng Nam"],
    ["DNA", "Đà Nẵng"], ["KH", "Khánh Hòa"], ["BDI", "Bình Định"], ["QT", "Quảng Trị"],
    ["QB", "Quảng Bình"], ["GL", "Gia Lai"], ["NT", "Ninh Thuận"], ["QNG", "Quảng Ngãi"],
    ["DNO", "Đắk Nông"], ["KT", "Kon Tum"]
  ]
};

const SESSION_KEY = "casino.lotto.session";

const state = {
  apiBase: new URLSearchParams(location.search).get("api") || "http://127.0.0.1:3000",
  session: null,
  wallet: null,
  periods: [],
  periodId: "",
  station: "",
  betType: "BAO_LO_2",
  hundred: 0,
  selected2: new Set(),
  selected3: new Set(),
  points: 1,
  lines: []
};

const els = {
  authPanel: document.getElementById("auth-panel"),
  boardApp: document.getElementById("board-app"),
  banner: document.getElementById("banner"),
  authBanner: document.getElementById("auth-banner"),
  toast: document.getElementById("toast"),
  periodGrid: document.getElementById("period-grid"),
  stationRow: document.getElementById("station-row"),
  station: document.getElementById("station"),
  betTypes: document.getElementById("bet-types"),
  board: document.getElementById("board"),
  hundreds: document.getElementById("hundreds"),
  hundredRow: document.getElementById("hundred-row"),
  points: document.getElementById("points"),
  draft: document.getElementById("draft-lines"),
  stake: document.getElementById("stake-total"),
  win: document.getElementById("win-total"),
  selectedLine: document.getElementById("selected-line"),
  betHint: document.getElementById("bet-hint"),
  boardTitle: document.getElementById("board-title"),
  ticketContext: document.getElementById("ticket-context"),
  walletAvailable: document.getElementById("wallet-available"),
  walletLocked: document.getElementById("wallet-locked"),
  playerMeta: document.getElementById("player-meta")
};

function betMeta(id = state.betType) {
  return BET_TYPES.find((item) => item.id === id);
}

function currentPeriod() {
  return state.periods.find((item) => item.id === state.periodId) || null;
}

function isNorthProduct(product) {
  return product === "NORTH" || product === "FAST_1M" || product === "FAST_5M";
}

function unitPrice(product, betType) {
  if (betType === "BAO_LO_2" || betType === "BAO_LO_3") {
    return isNorthProduct(product) ? 2300 : 1800;
  }
  return 100;
}

function selectedSet() {
  return betMeta().digits === 3 ? state.selected3 : state.selected2;
}

function formatXu(value) {
  return `${Number(value).toLocaleString("vi-VN")} xu`;
}

function formatTime(iso) {
  return new Date(iso).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit"
  });
}

function showBanner(message, ok = false) {
  const target = els.boardApp.hidden ? els.authBanner : els.banner;
  const other = target === els.banner ? els.authBanner : els.banner;
  other.hidden = true;
  other.textContent = "";
  target.hidden = !message;
  target.textContent = message || "";
  target.classList.toggle("is-ok", Boolean(ok));
}

function showToast(message) {
  els.toast.hidden = !message;
  els.toast.textContent = message || "";
}

function saveSession() {
  if (!state.session) {
    sessionStorage.removeItem(SESSION_KEY);
    return;
  }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
}

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
  } catch {
    return null;
  }
}

async function api(path, { method = "GET", body, token } = {}) {
  let response;
  try {
    response = await fetch(`${state.apiBase}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (error) {
    throw new Error(`Không kết nối được API: ${error instanceof Error ? error.message : "lỗi mạng"}`);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = payload.error ? `${payload.error}: ` : "";
    throw new Error(`${code}${payload.message || `HTTP ${response.status}`}`);
  }
  return payload;
}

function applyWallet(wallet) {
  if (!wallet) return;
  state.wallet = wallet;
  els.walletAvailable.textContent = formatXu(wallet.available);
  els.walletLocked.textContent = `Locked ${Number(wallet.locked).toLocaleString("vi-VN")}`;
}

function currentSelectionValid() {
  const meta = betMeta();
  const nums = [...selectedSet()];
  const points = Number(els.points.value);
  if (!Number.isInteger(points) || points < 1) return false;
  if (meta.combo) return nums.length === meta.combo && new Set(nums).size === meta.combo;
  return nums.length > 0;
}

function lineQuote(product, betType, numbers, points) {
  const meta = betMeta(betType);
  const unit = unitPrice(product, betType);
  const stakeCount = meta.combo ? 1 : numbers.length;
  const stake = unit * points * stakeCount;
  const win = meta.payout * points * (meta.combo ? 1 : numbers.length);
  return { stake, win };
}

function ticketQuote() {
  const period = currentPeriod();
  const product = period?.product || "NORTH";
  let stake = 0;
  let win = 0;
  for (const line of state.lines) {
    const quote = lineQuote(product, line.betType, line.numbers, line.points);
    stake += quote.stake;
    win += quote.win;
  }
  if (currentSelectionValid()) {
    const quote = lineQuote(product, state.betType, [...selectedSet()].sort(), Number(els.points.value));
    stake += quote.stake;
    win += quote.win;
  }
  return { stake, win };
}

function renderWalletHeader() {
  const user = state.session?.user;
  els.playerMeta.textContent = user
    ? `${user.username || user.email || user.phone} · 1 điểm theo loại cược`
    : "1 điểm · xu ảo";
  applyWallet(state.wallet);
}

function renderPeriods() {
  els.periodGrid.innerHTML = "";
  if (!state.periods.length) {
    els.periodGrid.textContent = "Không có kỳ đang mở.";
    return;
  }
  for (const period of state.periods) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "period";
    btn.dataset.periodId = period.id;
    btn.setAttribute("aria-selected", period.id === state.periodId ? "true" : "false");
    if (period.id === state.periodId) btn.classList.add("is-active");
    btn.innerHTML = `<strong>${PRODUCT_LABEL[period.product] || period.product}</strong><small>Cut-off ${formatTime(period.cutoffAt)}</small>`;
    btn.addEventListener("click", () => selectPeriod(period.id));
    els.periodGrid.appendChild(btn);
  }
}

function renderStations() {
  const period = currentPeriod();
  const product = period?.product;
  const needsStation = product === "SOUTH" || product === "CENTRAL";
  els.stationRow.hidden = !needsStation;
  if (!needsStation) {
    state.station = product === "NORTH" ? "MB" : product ? "FAST" : "";
    return;
  }
  const options = STATIONS[product] || [];
  els.station.innerHTML = options
    .map(([code, name]) => `<option value="${code}">${name} (${code})</option>`)
    .join("");
  if (!options.some(([code]) => code === state.station)) {
    state.station = options[0]?.[0] || "";
  }
  els.station.value = state.station;
}

function renderBetTypes() {
  els.betTypes.innerHTML = "";
  for (const item of BET_TYPES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bet-type";
    btn.textContent = item.label;
    btn.dataset.betType = item.id;
    if (item.id === state.betType) btn.classList.add("is-active");
    btn.addEventListener("click", () => switchBetType(item.id));
    els.betTypes.appendChild(btn);
  }
  const meta = betMeta();
  const period = currentPeriod();
  const price = period ? unitPrice(period.product, meta.id) : unitPrice("NORTH", meta.id);
  els.betHint.textContent = meta.combo
    ? `${meta.label}: chọn đúng ${meta.combo} số khác nhau. Giá ${price.toLocaleString("vi-VN")} xu / điểm.`
    : `${meta.label}: ${meta.digits} chữ số. Giá ${price.toLocaleString("vi-VN")} xu / điểm / số.`;
}

function renderHundreds() {
  const three = betMeta().digits === 3;
  els.hundreds.hidden = !three;
  els.boardTitle.textContent = three ? "Chọn số 000–999 trên bảng 00–99" : "Chọn số 00–99";
  document.getElementById("quick-input").placeholder = three ? "007 145 989" : "07 45 89";
  els.hundredRow.innerHTML = "";
  if (!three) return;
  for (let d = 0; d <= 9; d += 1) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = String(d);
    if (d === state.hundred) btn.classList.add("is-active");
    btn.addEventListener("click", () => {
      state.hundred = d;
      renderBoard();
      renderHundreds();
    });
    els.hundredRow.appendChild(btn);
  }
}

function cellCode(n) {
  const two = String(n).padStart(2, "0");
  return betMeta().digits === 3 ? `${state.hundred}${two}` : two;
}

function renderBoard() {
  const selected = selectedSet();
  els.board.innerHTML = "";
  for (let i = 0; i < 100; i += 1) {
    const code = cellCode(i);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = String(i).padStart(2, "0");
    btn.dataset.num = code;
    btn.setAttribute("aria-pressed", selected.has(code) ? "true" : "false");
    btn.setAttribute("aria-label", `Số ${code}`);
    if (selected.has(code)) btn.classList.add("is-on");
    btn.addEventListener("click", () => toggleNumber(code));
    els.board.appendChild(btn);
  }
}

function fillQuick() {
  const head = document.getElementById("quick-head");
  const tail = document.getElementById("quick-tail");
  head.innerHTML = "";
  tail.innerHTML = "";
  for (let d = 0; d <= 9; d += 1) {
    const h = document.createElement("button");
    h.type = "button";
    h.className = "chip";
    h.textContent = String(d);
    h.addEventListener("click", () => selectHead(d));
    head.appendChild(h);
    const t = document.createElement("button");
    t.type = "button";
    t.className = "chip";
    t.textContent = String(d);
    t.addEventListener("click", () => selectTail(d));
    tail.appendChild(t);
  }
}

function replaceSelection(codes) {
  const selected = selectedSet();
  selected.clear();
  for (const code of codes) selected.add(code);
  afterSelectionChange();
}

function toggleNumber(code) {
  const selected = selectedSet();
  if (selected.has(code)) selected.delete(code);
  else selected.add(code);
  afterSelectionChange();
}

function mappedBoardNumbers(twoDigitList) {
  if (betMeta().digits === 3) {
    return twoDigitList.map((code) => `${state.hundred}${code}`);
  }
  return twoDigitList;
}

function selectHead(d) {
  const list = [];
  for (let i = 0; i < 10; i += 1) list.push(`${d}${i}`);
  applyQuick(list, `Đã chọn đầu ${d}.`);
}

function selectTail(d) {
  const list = [];
  for (let i = 0; i < 10; i += 1) list.push(`${i}${d}`);
  applyQuick(list, `Đã chọn đuôi ${d}.`);
}

function applyQuick(twoDigitList, message) {
  const codes = mappedBoardNumbers(twoDigitList);
  const meta = betMeta();
  if (meta.combo) {
    replaceSelection(codes.slice(0, meta.combo));
    showToast(`${message} ${meta.label} giữ ${meta.combo} số đầu của nhóm chọn nhanh.`);
    return;
  }
  replaceSelection(codes);
  showToast(message);
}

function selectParity(even) {
  const list = [];
  for (let i = 0; i < 100; i += 1) {
    if ((i % 2 === 0) === even) list.push(String(i).padStart(2, "0"));
  }
  applyQuick(list, even ? "Đã chọn các số chẵn." : "Đã chọn các số lẻ.");
}

function selectDoubles() {
  const list = [];
  for (let i = 0; i < 10; i += 1) list.push(`${i}${i}`);
  applyQuick(list, "Đã chọn số kép.");
}

function selectRandom() {
  const meta = betMeta();
  const pool = [];
  const max = meta.digits === 3 ? 1000 : 100;
  const width = meta.digits;
  for (let i = 0; i < max; i += 1) pool.push(String(i).padStart(width, "0"));
  const count = meta.combo || (meta.digits === 3 ? 1 : 2);
  const picked = [];
  while (picked.length < count && pool.length) {
    const index = Math.floor(Math.random() * pool.length);
    picked.push(pool.splice(index, 1)[0]);
  }
  replaceSelection(picked);
  showToast(`Đã chọn ngẫu nhiên ${picked.join(" ")}.`);
}

function parseQuickInput() {
  const typed = document.getElementById("quick-input").value.trim();
  if (!typed) return;
  const meta = betMeta();
  const selected = selectedSet();
  typed.split(/[\s,]+/).forEach((token) => {
    if (meta.digits === 2 && /^\d{1,2}$/.test(token)) selected.add(token.padStart(2, "0"));
    if (meta.digits === 3 && /^\d{1,3}$/.test(token)) selected.add(token.padStart(3, "0"));
  });
  document.getElementById("quick-input").value = "";
  afterSelectionChange();
}

function afterSelectionChange() {
  renderBoard();
  renderDraft();
  renderTotals();
  const nums = [...selectedSet()].sort();
  els.selectedLine.textContent = nums.length ? `Đang chọn: ${nums.join(" ")}` : "Chưa chọn số.";
}

function switchBetType(next) {
  if (next === state.betType) return;
  state.betType = next;
  renderBetTypes();
  renderHundreds();
  afterSelectionChange();
  showBanner("");
  showToast(`Đã chuyển sang ${betMeta().label}. Kỳ, đài, điểm và các dòng vé giữ nguyên.`);
}

function selectPeriod(periodId) {
  if (state.periodId && state.periodId !== periodId && (state.lines.length || selectedSet().size)) {
    state.lines = [];
    state.selected2.clear();
    state.selected3.clear();
    showToast("Đổi kỳ quay. Các dòng vé của kỳ trước đã được xóa.");
  }
  state.periodId = periodId;
  renderPeriods();
  renderStations();
  renderBetTypes();
  renderTicketContext();
  afterSelectionChange();
}

function renderTicketContext() {
  const period = currentPeriod();
  if (!period) {
    els.ticketContext.textContent = "Chọn kỳ quay trước khi đặt vé.";
    return;
  }
  const station = state.station || "—";
  els.ticketContext.textContent = `${PRODUCT_LABEL[period.product]} · đài ${station} · đổi loại cược không xóa vé.`;
}

function addCurrentLine() {
  parseQuickInput();
  if (!currentSelectionValid()) {
    const meta = betMeta();
    showBanner(meta.combo ? `${meta.label} cần đúng ${meta.combo} số khác nhau.` : "Chọn ít nhất một số.");
    return;
  }
  const points = Number(els.points.value);
  state.lines.push({
    betType: state.betType,
    numbers: [...selectedSet()].sort(),
    points
  });
  selectedSet().clear();
  showBanner("");
  afterSelectionChange();
  showToast("Đã thêm dòng vào vé. Có thể đổi loại cược và chọn tiếp.");
}

function renderDraft() {
  if (!state.lines.length) {
    els.draft.innerHTML = "<li>Chưa có dòng đã thêm. Số đang chọn vẫn được tính vào tổng.</li>";
    return;
  }
  els.draft.innerHTML = state.lines
    .map((line, index) => {
      const label = betMeta(line.betType).label;
      return `<li><span>${label} · ${line.numbers.join(" ")} · ${line.points} điểm</span><button type="button" data-remove="${index}">Xóa</button></li>`;
    })
    .join("");
}

function renderTotals() {
  const quote = ticketQuote();
  els.stake.textContent = formatXu(quote.stake);
  els.win.textContent = formatXu(quote.win);
}

function linesToPlace() {
  const lines = state.lines.map((line) => ({
    betType: line.betType,
    numbers: line.numbers,
    points: line.points
  }));
  if (currentSelectionValid()) {
    lines.push({
      betType: state.betType,
      numbers: [...selectedSet()].sort(),
      points: Number(els.points.value)
    });
  }
  return lines;
}

async function refreshSession() {
  if (!state.session?.refreshToken) return false;
  try {
    const next = await api("/auth/refresh", { method: "POST", body: { refreshToken: state.session.refreshToken } });
    state.session = next;
    applyWallet(next.wallet);
    saveSession();
    return true;
  } catch {
    state.session = null;
    saveSession();
    return false;
  }
}

async function authorized(path, options = {}) {
  try {
    return await api(path, { ...options, token: state.session?.accessToken });
  } catch (error) {
    if (String(error.message).includes("UNAUTHORIZED") && (await refreshSession())) {
      return api(path, { ...options, token: state.session.accessToken });
    }
    throw error;
  }
}

async function loadPeriods() {
  const payload = await authorized("/lotto/periods");
  state.periods = payload.periods || [];
  if (!state.periods.some((item) => item.id === state.periodId)) {
    state.periodId = state.periods[0]?.id || "";
  }
  renderPeriods();
  renderStations();
  renderBetTypes();
  renderTicketContext();
  renderTotals();
}

async function enterApp(session) {
  state.session = session;
  applyWallet(session.wallet);
  saveSession();
  els.authPanel.hidden = true;
  els.boardApp.hidden = false;
  renderWalletHeader();
  try {
    await loadPeriods();
    showBanner("");
  } catch (error) {
    showBanner(error.message);
  }
}

async function placeTicket() {
  showBanner("");
  parseQuickInput();
  const period = currentPeriod();
  if (!period) {
    showBanner("Chưa chọn kỳ quay.");
    return;
  }
  if ((period.product === "SOUTH" || period.product === "CENTRAL") && !state.station) {
    showBanner("Chọn đài trước khi đặt vé.");
    return;
  }
  const lines = linesToPlace();
  if (!lines.length) {
    showBanner("Chọn số hoặc thêm dòng vào vé trước khi đặt.");
    return;
  }
  try {
    const ticket = await authorized("/lotto/tickets", {
      method: "POST",
      body: {
        periodId: period.id,
        station: state.station,
        idempotencyKey: crypto.randomUUID(),
        lines
      }
    });
    applyWallet(ticket.wallet);
    state.lines = [];
    state.selected2.clear();
    state.selected3.clear();
    afterSelectionChange();
    showToast("");
    showBanner(`Đã nhận vé ${ticket.id}. Khóa ${formatXu(ticket.stakeAmount)}.`, true);
  } catch (error) {
    showBanner(error.message);
    if (String(error.message).includes("CUTOFF")) {
      try {
        await loadPeriods();
      } catch {
        /* keep the place error */
      }
    }
  }
}

document.getElementById("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showBanner("");
  try {
    const session = await api("/auth/login", {
      method: "POST",
      body: {
        identifier: document.getElementById("identifier").value.trim(),
        password: document.getElementById("password").value
      }
    });
    await enterApp(session);
  } catch (error) {
    showBanner(error.message);
  }
});

document.getElementById("btn-register").addEventListener("click", async () => {
  showBanner("");
  const identifier = document.getElementById("identifier").value.trim();
  const password = document.getElementById("password").value;
  try {
    const session = await api("/auth/register", {
      method: "POST",
      body: { username: identifier, password }
    });
    await enterApp(session);
  } catch (error) {
    showBanner(error.message);
  }
});

document.getElementById("btn-add").addEventListener("click", addCurrentLine);
document.getElementById("btn-place").addEventListener("click", () => {
  placeTicket();
});
document.getElementById("points").addEventListener("input", () => {
  state.points = Number(els.points.value) || 1;
  renderTotals();
});
document.getElementById("quick-input").addEventListener("change", parseQuickInput);
els.station.addEventListener("change", () => {
  state.station = els.station.value;
  renderTicketContext();
});
els.draft.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove]");
  if (!button) return;
  state.lines.splice(Number(button.dataset.remove), 1);
  renderDraft();
  renderTotals();
});
document.querySelectorAll("[data-quick]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.quick === "even") selectParity(true);
    if (btn.dataset.quick === "odd") selectParity(false);
    if (btn.dataset.quick === "double") selectDoubles();
    if (btn.dataset.quick === "random") selectRandom();
    if (btn.dataset.quick === "clear") {
      selectedSet().clear();
      afterSelectionChange();
      showToast("Đã bỏ chọn số.");
    }
  });
});

fillQuick();
renderBetTypes();
renderHundreds();
renderBoard();
renderDraft();
renderTotals();

const restored = loadSession();
if (restored?.accessToken) {
  enterApp(restored);
}
