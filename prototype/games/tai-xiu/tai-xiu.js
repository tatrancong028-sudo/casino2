const MIN_BET = 10;
const STAKE_STEP = 10;
const MAX_BET = 100000;
const START_WALLET = 12500;
const SAMPLE_DICE = [4, 6, 5];

const BET_HISTORY = [
  { round: 1285, side: "TAI", placed: 100, refund: 0, effective: 100, result: "TAI 15", credit: 198 },
  { round: 1284, side: "XIU", placed: 200, refund: 50, effective: 150, result: "TAI 12", credit: 0 },
  { round: 1283, side: "TAI", placed: 70, refund: 70, effective: 0, result: "Cân cửa", credit: 70 },
  { round: 1282, side: "XIU", placed: 100, refund: 0, effective: 100, result: "BÃO 4-4-4", credit: 420 },
  { round: 1281, side: "TAI", placed: 50, refund: 0, effective: 50, result: "XIU 8", credit: 0 },
  { round: 1280, side: "XIU", placed: 500, refund: 0, effective: 500, result: "XIU 9", credit: 990 },
  { round: 1279, side: "TAI", placed: 1000, refund: 200, effective: 800, result: "TAI 16", credit: 1584 },
  { round: 1278, side: "XIU", placed: 10, refund: 0, effective: 10, result: "BÃO 1-1-1", credit: 36 },
];

const PIP_MAP = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

let chip = 10;
let wallet = START_WALLET;
let bets = { TAI: 0, XIU: 0 };
let lockedSide = null;
let zoom = 1;
let phase = "BETTING";
let timer = 45;
let timerId = null;
let bowlOpen = false;
let dice = [1, 1, 1];
let history = buildHistory(100);
let squeezeStartY = null;

const toast = document.getElementById("toast");
const bowlWrap = document.getElementById("bowl-wrap");
const bowl = document.getElementById("bowl");
const modal = document.getElementById("history-modal");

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

function classify(faces) {
  const sum = faces[0] + faces[1] + faces[2];
  if (faces[0] === faces[1] && faces[1] === faces[2]) return { key: "BAO", label: "Bão", sum };
  if (sum >= 4 && sum <= 10) return { key: "XIU", label: "Xỉu", sum };
  return { key: "TAI", label: "Tài", sum };
}

function buildHistory(count) {
  const rand = mulberry32(20261220);
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const faces = [1, 2, 3].map(() => 1 + Math.floor(rand() * 6));
    const info = classify(faces);
    rows.push({ round: 1186 + i, faces, ...info });
  }
  return rows;
}

function renderDie(el, face) {
  el.dataset.face = String(face);
  el.setAttribute("aria-label", `Xúc xắc mặt ${face}`);
  el.innerHTML = "";
  const on = new Set(PIP_MAP[face]);
  for (let i = 0; i < 9; i += 1) {
    const pip = document.createElement("span");
    pip.className = "pip";
    if (!on.has(i)) pip.style.visibility = "hidden";
    el.appendChild(pip);
  }
}

function renderDice() {
  $$(".die").forEach((el, i) => renderDie(el, dice[i]));
}

function renderWallet() {
  document.getElementById("wallet").textContent = formatXu(wallet);
}

function currentStake() {
  return bets.TAI + bets.XIU;
}

function renderBets() {
  $$(".spot").forEach((spot) => {
    const key = spot.dataset.spot;
    spot.querySelector("[data-amt]").textContent = bets[key].toLocaleString("vi-VN");
    spot.classList.toggle("is-on", bets[key] > 0);
    const blocked = lockedSide && lockedSide !== key;
    spot.disabled = phase !== "BETTING";
    spot.classList.toggle("is-locked", Boolean(blocked));
  });
}

function setPhase(next, seconds) {
  phase = next;
  timer = seconds;
  const labels = { BETTING: "Đặt cược", BALANCING: "Cân cửa", REVEAL: "Mở bát" };
  document.getElementById("phase-label").textContent = labels[next];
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
  const sums = document.getElementById("road-sums");
  grid.innerHTML = "";
  sums.innerHTML = "";
  const counts = { TAI: 0, XIU: 0, BAO: 0 };
  history.forEach((row) => {
    counts[row.key] += 1;
    const cell = document.createElement("span");
    cell.className = row.key === "TAI" ? "is-tai" : row.key === "XIU" ? "is-xiu" : "is-bao";
    cell.title = `Phiên ${row.round}: ${row.label} ${row.faces.join("-")} · tổng ${row.sum}`;
    cell.textContent = String(row.sum);
    grid.appendChild(cell);
  });
  history.slice(-12).forEach((row) => {
    const li = document.createElement("li");
    li.textContent = String(row.sum);
    li.title = `Phiên ${row.round} · ${row.label}`;
    sums.appendChild(li);
  });
  document.getElementById("roads-stats").innerHTML = `
    <span>Tài <strong class="mono">${counts.TAI}</strong></span>
    <span>Xỉu <strong class="mono">${counts.XIU}</strong></span>
    <span>Bão <strong class="mono">${counts.BAO}</strong></span>
    <span>100 phiên</span>
  `;
}

function renderHistory() {
  const body = document.getElementById("history-body");
  const cards = document.getElementById("history-cards");
  body.innerHTML = "";
  cards.innerHTML = "";
  BET_HISTORY.forEach((row) => {
    const side = row.side === "TAI" ? "Tài" : "Xỉu";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="mono">${row.round}</td>
      <td>${side}</td>
      <td class="mono">${row.placed.toLocaleString("vi-VN")}</td>
      <td class="mono">${row.refund.toLocaleString("vi-VN")}</td>
      <td class="mono">${row.effective.toLocaleString("vi-VN")}</td>
      <td>${row.result}</td>
      <td class="mono">${row.credit.toLocaleString("vi-VN")}</td>
    `;
    body.appendChild(tr);

    const li = document.createElement("li");
    li.innerHTML = `
      <p><strong>Phiên ${row.round}</strong> · ${side}</p>
      <p class="mono">Đặt ${row.placed.toLocaleString("vi-VN")} · Hoàn ${row.refund.toLocaleString("vi-VN")} · Hiệu lực ${row.effective.toLocaleString("vi-VN")}</p>
      <p>${row.result} · nhận <span class="mono">${row.credit.toLocaleString("vi-VN")}</span> xu</p>
    `;
    cards.appendChild(li);
  });
}

function closeBowl() {
  bowlOpen = false;
  bowlWrap.classList.remove("is-open");
  document.getElementById("result-label").textContent = "Chờ mở bát";
  document.getElementById("bowl-hint").textContent = "Kéo bát lên để nặn, hoặc bấm Mở bát.";
}

function openBowl(sample) {
  dice = sample ? SAMPLE_DICE.slice() : dice;
  renderDice();
  bowlOpen = true;
  bowlWrap.classList.add("is-open");
  const info = classify(dice);
  document.getElementById("result-label").textContent = `${dice.join(" · ")} · tổng ${info.sum} · ${info.label}`;
  document.getElementById("bowl-hint").textContent = "Bát đã mở. Ba viên xúc xắc hiện trên bàn.";
  setPhase("REVEAL", 10);
}

function shakeBowl() {
  closeBowl();
  dice = [1, 2, 3].map(() => 1 + Math.floor(Math.random() * 6));
  renderDice();
  bowlWrap.classList.add("is-shaking");
  window.setTimeout(() => bowlWrap.classList.remove("is-shaking"), 420);
  setPhase("BETTING", 45);
  setToast("Bát đang lắc. Xúc xắc úp đến khi mở bát.");
}

function placeBet(side) {
  if (phase !== "BETTING") {
    setToast("Ngoài pha đặt cược. Không nhận thêm xu.");
    return;
  }
  if (lockedSide && lockedSide !== side) {
    setToast("Mỗi phiên chỉ đặt một cửa. Cược cửa kia bị từ chối.");
    return;
  }
  if (chip < MIN_BET || chip % STAKE_STEP !== 0) {
    setToast("Mức cược phải từ 10 xu và là bội của 10.");
    return;
  }
  if (currentStake() + chip > MAX_BET) {
    setToast("Vượt hạn mức 100.000 xu mỗi phiên.");
    return;
  }
  if (chip > wallet) {
    setToast("Không đủ xu ảo.");
    return;
  }
  bets[side] += chip;
  wallet -= chip;
  lockedSide = side;
  renderBets();
  renderWallet();
  setToast(`Đặt ${formatXu(chip)} vào ${side === "TAI" ? "Tài" : "Xỉu"}.`);
}

function tick() {
  timer -= 1;
  if (timer > 0) {
    document.getElementById("timer").textContent = `${timer}s`;
    return;
  }
  if (phase === "BETTING") {
    setPhase("BALANCING", 5);
    setToast("Hết 45s. Khóa cược và cân cửa.");
    return;
  }
  if (phase === "BALANCING") {
    shakeBowl();
    openBowl(true);
    setToast("Mở bát mẫu. Prototype không gọi backend.");
    return;
  }
  bets = { TAI: 0, XIU: 0 };
  lockedSide = null;
  wallet = START_WALLET;
  renderWallet();
  closeBowl();
  setPhase("BETTING", 45);
  const nextRound = Number(document.getElementById("round-no").textContent) + 1;
  document.getElementById("round-no").textContent = String(nextRound);
}

function openHistory() {
  modal.hidden = false;
  document.getElementById("btn-history-close").focus();
}

function closeHistory() {
  modal.hidden = true;
  document.getElementById("btn-history").focus();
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
  wallet += currentStake();
  bets = { TAI: 0, XIU: 0 };
  lockedSide = null;
  renderBets();
  renderWallet();
  setToast("Đã xóa cược trên bàn.");
});

document.getElementById("btn-allin").addEventListener("click", () => {
  if (phase !== "BETTING") {
    setToast("Tất tay chỉ dùng trong pha đặt cược.");
    return;
  }
  const side = lockedSide || "TAI";
  const room = Math.min(wallet, MAX_BET - currentStake());
  const stake = Math.floor(room / STAKE_STEP) * STAKE_STEP;
  if (stake < MIN_BET) {
    setToast("Không đủ xu để tất tay.");
    return;
  }
  bets[side] += stake;
  wallet -= stake;
  lockedSide = side;
  renderBets();
  renderWallet();
  setToast(`Tất tay ${formatXu(stake)} vào ${side === "TAI" ? "Tài" : "Xỉu"}.`);
});

document.getElementById("btn-confirm").addEventListener("click", () => {
  if (!currentStake()) {
    setToast("Chọn Tài hoặc Xỉu trước khi xác nhận.");
    return;
  }
  setToast(`Prototype ghi nhận ${formatXu(currentStake())}. Không gọi backend.`);
});

document.getElementById("btn-shake").addEventListener("click", shakeBowl);
document.getElementById("btn-open").addEventListener("click", () => {
  if (!bowlOpen) openBowl(true);
  setToast("Mở bát mẫu: 4 · 6 · 5, tổng 15, Tài.");
});

document.getElementById("btn-history").addEventListener("click", openHistory);
document.getElementById("btn-history-close").addEventListener("click", closeHistory);
modal.querySelector("[data-close-history]").addEventListener("click", closeHistory);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modal.hidden) closeHistory();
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
    const lift = Math.min(72, dy);
    bowl.style.transform = `translateY(${-lift}px)`;
  }
});

bowl.addEventListener("pointerup", (event) => {
  if (squeezeStartY == null) return;
  const dy = squeezeStartY - event.clientY;
  squeezeStartY = null;
  bowl.style.transform = "";
  if (dy > 36) {
    openBowl(true);
    setToast("Nặn bát: 4 · 6 · 5, tổng 15, Tài.");
  }
});

document.addEventListener("viewportchange", () => {
  document.querySelector(".taixiu").classList.toggle("is-mobile", isMobileView());
});

renderDice();
renderBets();
renderWallet();
renderRoads();
renderHistory();
applyZoom();
closeBowl();
setPhase("BETTING", 45);
timerId = setInterval(tick, 1000);
document.querySelector(".taixiu").classList.toggle("is-mobile", isMobileView());
void timerId;
