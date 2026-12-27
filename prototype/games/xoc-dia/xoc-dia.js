const MIN_BET = 10;
const STAKE_STEP = 10;
const START_WALLET = 12500;
const SAMPLE_FACES = ["RED", "RED", "RED", "WHITE"];
const SPOTS = ["EVEN", "ODD", "FOUR_RED", "FOUR_WHITE", "THREE_RED", "THREE_WHITE"];

const USER_MAX = {
  EVEN: 100000,
  ODD: 100000,
  FOUR_RED: 5000,
  FOUR_WHITE: 5000,
  THREE_RED: 20000,
  THREE_WHITE: 20000,
};

const TABLE_MAX = {
  FOUR_RED: 20000,
  FOUR_WHITE: 20000,
};

const SPOT_NAME = {
  EVEN: "Chẵn",
  ODD: "Lẻ",
  FOUR_RED: "4 Đỏ",
  FOUR_WHITE: "4 Trắng",
  THREE_RED: "3 Đỏ 1 Trắng",
  THREE_WHITE: "3 Trắng 1 Đỏ",
};

const PHASE_LABEL = {
  SHAKING: "Xóc đĩa",
  BETTING: "Đặt cược",
  LOCKING: "Khóa bàn",
  OPENING: "Mở bát",
};

let chip = 10;
let wallet = START_WALLET;
let bets = emptyBets();
let tableBets = { FOUR_RED: 4200, FOUR_WHITE: 3100 };
let zoom = 1;
let phase = "BETTING";
let timer = 30;
let timerId = null;
let bowlOpen = false;
let faces = SAMPLE_FACES.slice();
let history = buildHistory(100);
let squeezeStartY = null;
let settled = false;

const toast = document.getElementById("toast");
const plateWrap = document.getElementById("plate-wrap");
const bowl = document.getElementById("bowl");

function emptyBets() {
  return Object.fromEntries(SPOTS.map((key) => [key, 0]));
}

function setToast(msg) {
  toast.textContent = msg;
}

function mulberry32(seed) {
  let a = seed;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function classify(coinFaces) {
  const redCount = coinFaces.filter((face) => face === "RED").length;
  const even = redCount % 2 === 0;
  const winners = [even ? "EVEN" : "ODD"];
  if (redCount === 4) winners.push("FOUR_RED");
  if (redCount === 0) winners.push("FOUR_WHITE");
  if (redCount === 3) winners.push("THREE_RED");
  if (redCount === 1) winners.push("THREE_WHITE");
  const whiteCount = 4 - redCount;
  return {
    redCount,
    whiteCount,
    even,
    key: even ? "EVEN" : "ODD",
    label: even ? "Chẵn" : "Lẻ",
    position: redCount === 2 ? "2 Đỏ 2 Trắng" : `${redCount} Đỏ ${whiteCount} Trắng`,
    winners,
  };
}

function buildHistory(count) {
  const rand = mulberry32(20261220);
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const coinFaces = [0, 1, 2, 3].map(() => (rand() < 0.5 ? "RED" : "WHITE"));
    rows.push({ round: 1186 + i, faces: coinFaces, ...classify(coinFaces) });
  }
  return rows;
}

function currentStake() {
  return SPOTS.reduce((sum, key) => sum + bets[key], 0);
}

function payoutCredit(spot, stake) {
  if (stake <= 0) return 0;
  if (spot === "EVEN" || spot === "ODD") return stake + Math.floor((stake * 96) / 100);
  if (spot === "FOUR_RED" || spot === "FOUR_WHITE") return stake * 13;
  return stake + Math.floor((stake * 26) / 10);
}

function renderCoins() {
  $$(".quan").forEach((el, i) => {
    const face = faces[i];
    el.dataset.face = face;
    el.querySelector(".quan__mark").textContent = face === "RED" ? "Đỏ" : "Trắng";
    el.setAttribute("aria-label", `Quân vị ${i + 1} ${face === "RED" ? "Đỏ" : "Trắng"}`);
  });
}

function renderWallet() {
  document.getElementById("wallet").textContent = formatXu(wallet);
}

function renderBets() {
  $$(".spot").forEach((spot) => {
    const key = spot.dataset.spot;
    spot.querySelector("[data-amt]").textContent = bets[key].toLocaleString("vi-VN");
    spot.classList.toggle("is-on", bets[key] > 0);
    spot.disabled = phase !== "BETTING";
  });
}

function highlightWinners(info) {
  $$(".spot").forEach((spot) => {
    spot.classList.toggle("is-win", Boolean(info && info.winners.includes(spot.dataset.spot)));
  });
}

function setPhase(next, seconds) {
  phase = next;
  timer = seconds;
  document.getElementById("phase-label").textContent = PHASE_LABEL[next];
  document.getElementById("timer").textContent = `${timer}s`;
  renderBets();
}

function applyZoom() {
  const body = document.getElementById("roads-body");
  body.style.transform = `scale(${zoom})`;
  body.style.width = `${100 / zoom}%`;
  document.getElementById("roads-zoom-label").textContent = `${Math.round(zoom * 100)}%`;
}

function renderRoads() {
  const grid = document.getElementById("road-grid");
  const recent = document.getElementById("road-recent");
  grid.innerHTML = "";
  recent.innerHTML = "";
  const counts = { EVEN: 0, ODD: 0, 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
  history.forEach((row) => {
    counts[row.key] += 1;
    counts[row.redCount] += 1;
    const cell = document.createElement("span");
    cell.className = row.key === "EVEN" ? "is-even" : "is-odd";
    cell.title = `Phiên ${row.round}: ${row.label} · ${row.position}`;
    cell.textContent = String(row.redCount);
    grid.appendChild(cell);
  });
  history.slice(-12).forEach((row) => {
    const li = document.createElement("li");
    li.innerHTML = `<strong>${row.redCount}</strong>${row.label}`;
    li.title = `Phiên ${row.round} · ${row.position}`;
    recent.appendChild(li);
  });
  document.getElementById("roads-stats").innerHTML = `
    <span>Chẵn <strong class="mono">${counts.EVEN}</strong></span>
    <span>Lẻ <strong class="mono">${counts.ODD}</strong></span>
    <span>0 Đỏ <strong class="mono">${counts[0]}</strong></span>
    <span>1 Đỏ <strong class="mono">${counts[1]}</strong></span>
    <span>2 Đỏ <strong class="mono">${counts[2]}</strong></span>
    <span>3 Đỏ <strong class="mono">${counts[3]}</strong></span>
    <span>4 Đỏ <strong class="mono">${counts[4]}</strong></span>
    <span>100 phiên</span>
  `;
}

function closeBowl() {
  bowlOpen = false;
  settled = false;
  plateWrap.classList.remove("is-open");
  highlightWinners(null);
  document.getElementById("result-label").textContent = "Chờ mở bát";
  document.getElementById("plate-hint").textContent = "Kéo bát lên để mở, hoặc bấm Mở bát.";
}

function settleBets(info) {
  if (settled) return 0;
  let credit = 0;
  info.winners.forEach((spot) => {
    credit += payoutCredit(spot, bets[spot]);
  });
  wallet += credit;
  settled = true;
  return credit;
}

function openBowl(sample) {
  if (sample) faces = SAMPLE_FACES.slice();
  renderCoins();
  bowlOpen = true;
  plateWrap.classList.add("is-open");
  const info = classify(faces);
  highlightWinners(info);
  document.getElementById("result-label").textContent = `${info.position} · ${info.label}`;
  document.getElementById("plate-hint").textContent = "Bát đã mở. Bốn quân vị Đỏ / Trắng hiện trên đĩa.";
  const credit = settleBets(info);
  renderWallet();
  setPhase("OPENING", 10);
  return { info, credit };
}

function refundOpenBets() {
  if (settled) return;
  SPOTS.forEach((spot) => {
    wallet += bets[spot];
    if (TABLE_MAX[spot]) tableBets[spot] -= bets[spot];
  });
  bets = emptyBets();
  renderWallet();
}

function shakeBowl() {
  refundOpenBets();
  closeBowl();
  faces = [0, 1, 2, 3].map(() => (Math.random() < 0.5 ? "RED" : "WHITE"));
  renderCoins();
  plateWrap.classList.add("is-shaking");
  window.setTimeout(() => plateWrap.classList.remove("is-shaking"), 480);
  bets = emptyBets();
  renderBets();
  setPhase("BETTING", 30);
  setToast("Đĩa đang xóc. Quân vị úp đến khi mở bát.");
}

function placeBet(spot) {
  if (phase !== "BETTING") {
    setToast("Ngoài pha đặt cược. Không nhận thêm xu.");
    return;
  }
  if (chip < MIN_BET || chip % STAKE_STEP !== 0) {
    setToast("Mức cược phải từ 10 xu và là bội của 10.");
    return;
  }
  if (chip > wallet) {
    setToast("Không đủ xu ảo.");
    return;
  }
  if (bets[spot] + chip > USER_MAX[spot]) {
    setToast(`Vượt hạn mức ${USER_MAX[spot].toLocaleString("vi-VN")} xu trên cửa ${SPOT_NAME[spot]}.`);
    return;
  }
  if (TABLE_MAX[spot] && tableBets[spot] + chip > TABLE_MAX[spot]) {
    setToast(`Cửa ${SPOT_NAME[spot]} đã chạm trần bàn ${TABLE_MAX[spot].toLocaleString("vi-VN")} xu.`);
    return;
  }
  bets[spot] += chip;
  wallet -= chip;
  if (TABLE_MAX[spot]) tableBets[spot] += chip;
  renderBets();
  renderWallet();
  setToast(`Đặt ${formatXu(chip)} vào ${SPOT_NAME[spot]}.`);
}

function tick() {
  timer -= 1;
  if (timer > 0) {
    document.getElementById("timer").textContent = `${timer}s`;
    return;
  }
  if (phase === "BETTING") {
    setPhase("LOCKING", 3);
    setToast("Hết 30s. Khóa bàn, không nhận cược mới.");
    return;
  }
  if (phase === "LOCKING") {
    const { info, credit } = openBowl(true);
    setToast(
      credit
        ? `Mở bát mẫu: ${info.position}, ${info.label}. Nhận ${formatXu(credit)}.`
        : `Mở bát mẫu: ${info.position}, ${info.label}.`,
    );
    return;
  }
  startNextRound();
}

function startNextRound() {
  bets = emptyBets();
  settled = true;
  tableBets = { FOUR_RED: 4200, FOUR_WHITE: 3100 };
  wallet = START_WALLET;
  renderWallet();
  renderBets();
  const nextRound = Number(document.getElementById("round-no").textContent) + 1;
  document.getElementById("round-no").textContent = String(nextRound);
  shakeBowl();
}

$$(".chip-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    chip = Number(btn.dataset.chip);
    $$(".chip-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
  });
});

$$(".spot").forEach((spot) => {
  spot.addEventListener("click", () => placeBet(spot.dataset.spot));
});

document.getElementById("btn-clear").addEventListener("click", () => {
  if (phase !== "BETTING") {
    setToast("Chỉ xóa cược trong pha đặt cược.");
    return;
  }
  refundOpenBets();
  renderBets();
  setToast("Đã xóa cược trên bàn.");
});

document.getElementById("btn-confirm").addEventListener("click", () => {
  if (!currentStake()) {
    setToast("Chọn ít nhất một cửa trước khi xác nhận.");
    return;
  }
  setToast(`Prototype ghi nhận ${formatXu(currentStake())} trên các cửa đã chọn. Không gọi backend.`);
});

document.getElementById("btn-shake").addEventListener("click", shakeBowl);
document.getElementById("btn-open").addEventListener("click", () => {
  if (!bowlOpen) {
    const { info, credit } = openBowl(true);
    setToast(
      credit
        ? `Mở bát mẫu: 3 Đỏ 1 Trắng, Lẻ. Nhận ${formatXu(credit)}.`
        : "Mở bát mẫu: 3 Đỏ 1 Trắng, Lẻ.",
    );
  }
});

document.getElementById("roads-zoom-in").addEventListener("click", () => {
  zoom = Math.min(1.6, Math.round((zoom + 0.2) * 10) / 10);
  applyZoom();
});

document.getElementById("roads-zoom-out").addEventListener("click", () => {
  zoom = Math.max(0.6, Math.round((zoom - 0.2) * 10) / 10);
  applyZoom();
});

document.getElementById("roads-toggle").addEventListener("click", () => {
  const panel = document.getElementById("roads-panel");
  const collapsed = panel.classList.toggle("is-collapsed");
  const btn = document.getElementById("roads-toggle");
  btn.textContent = collapsed ? "Mở rộng" : "Thu gọn";
  btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
});

bowl.addEventListener("pointerdown", (event) => {
  squeezeStartY = event.clientY;
  bowl.setPointerCapture(event.pointerId);
});

bowl.addEventListener("pointermove", (event) => {
  if (squeezeStartY == null || bowlOpen) return;
  const dy = squeezeStartY - event.clientY;
  if (dy > 8) {
    const lift = Math.min(64, dy);
    bowl.style.transform = `translateY(${-lift}px)`;
  }
});

bowl.addEventListener("pointerup", (event) => {
  if (squeezeStartY == null) return;
  const dy = squeezeStartY - event.clientY;
  squeezeStartY = null;
  bowl.style.transform = "";
  if (dy > 36) {
    const { info } = openBowl(true);
    setToast(`Mở bát: ${info.position}, ${info.label}.`);
  }
});

document.addEventListener("viewportchange", () => {
  document.querySelector(".xocdia").classList.toggle("is-mobile", isMobileView());
});

renderCoins();
renderBets();
renderWallet();
renderRoads();
applyZoom();
closeBowl();
setPhase("BETTING", 30);
timerId = setInterval(tick, 1000);
document.querySelector(".xocdia").classList.toggle("is-mobile", isMobileView());
void timerId;
