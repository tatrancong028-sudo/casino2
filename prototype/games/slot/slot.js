const SYMBOLS = [
  { id: "TEN", name: "10", kind: "Thường", file: "ten" },
  { id: "JACK", name: "J", kind: "Thường", file: "jack" },
  { id: "QUEEN", name: "Q", kind: "Thường", file: "queen" },
  { id: "KING", name: "K", kind: "Thường", file: "king" },
  { id: "ACE", name: "A", kind: "Thường", file: "ace" },
  { id: "COIN", name: "Xu", kind: "Thường", file: "coin" },
  { id: "BELL", name: "Chuông", kind: "Thường", file: "bell" },
  { id: "BAR", name: "BAR", kind: "Thường", file: "bar" },
  { id: "SEVEN", name: "7", kind: "Thường", file: "seven" },
  { id: "WILD", name: "Wild", kind: "Wild", file: "wild" },
  { id: "SCATTER", name: "Scatter", kind: "Scatter", file: "scatter" },
  { id: "BONUS", name: "Bonus", kind: "Bonus", file: "bonus" },
];

const STRIPS = [
  ["TEN", "JACK", "QUEEN", "KING", "ACE", "TEN", "COIN", "JACK", "BELL", "QUEEN", "TEN", "BAR", "KING", "ACE", "SCATTER", "TEN", "JACK", "SEVEN", "QUEEN", "BONUS", "KING", "COIN", "ACE", "TEN", "BELL", "JACK", "QUEEN", "BAR", "KING", "ACE", "COIN", "TEN"],
  ["JACK", "TEN", "WILD", "QUEEN", "KING", "ACE", "TEN", "BELL", "JACK", "COIN", "QUEEN", "SCATTER", "KING", "BAR", "ACE", "TEN", "SEVEN", "JACK", "BONUS", "QUEEN", "KING", "WILD", "ACE", "COIN", "TEN", "BELL", "JACK", "QUEEN", "BAR", "KING", "ACE", "TEN"],
  ["QUEEN", "TEN", "JACK", "WILD", "KING", "ACE", "COIN", "TEN", "BELL", "JACK", "SCATTER", "QUEEN", "KING", "BAR", "ACE", "TEN", "SEVEN", "JACK", "BONUS", "QUEEN", "WILD", "KING", "ACE", "COIN", "TEN", "BELL", "JACK", "QUEEN", "BAR", "KING", "ACE", "SEVEN"],
  ["KING", "TEN", "JACK", "QUEEN", "WILD", "ACE", "TEN", "COIN", "BELL", "JACK", "QUEEN", "SCATTER", "KING", "BAR", "ACE", "TEN", "SEVEN", "JACK", "BONUS", "QUEEN", "KING", "WILD", "ACE", "COIN", "TEN", "BELL", "JACK", "QUEEN", "BAR", "SEVEN", "ACE", "KING"],
  ["ACE", "TEN", "JACK", "QUEEN", "KING", "WILD", "TEN", "COIN", "BELL", "JACK", "QUEEN", "SCATTER", "KING", "BAR", "ACE", "TEN", "SEVEN", "JACK", "BONUS", "QUEEN", "KING", "ACE", "WILD", "COIN", "TEN", "BELL", "JACK", "QUEEN", "BAR", "SEVEN", "KING", "ACE"],
];

const PAYLINES = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0],
  [2, 2, 1, 2, 2],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [1, 0, 1, 0, 1],
  [1, 2, 1, 2, 1],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
  [0, 2, 0, 2, 0],
  [2, 0, 2, 0, 2],
  [0, 2, 2, 2, 0],
  [2, 0, 0, 0, 2],
  [0, 0, 2, 0, 0],
  [2, 2, 0, 2, 2],
  [0, 2, 1, 2, 0],
  [2, 0, 1, 0, 2],
];

const PAYTABLE = {
  TEN: { 3: 11, 4: 30, 5: 80 },
  JACK: { 3: 10, 4: 30, 5: 100 },
  QUEEN: { 3: 15, 4: 40, 5: 120 },
  KING: { 3: 15, 4: 45, 5: 150 },
  ACE: { 3: 20, 4: 55, 5: 180 },
  COIN: { 3: 25, 4: 75, 5: 260 },
  BELL: { 3: 30, 4: 95, 5: 360 },
  BAR: { 3: 40, 4: 140, 5: 560 },
  SEVEN: { 3: 55, 4: 190, 5: 920 },
  WILD: { 5: 1500 },
};

const MIN_BET = 50;
const MAX_BET = 50000;
const STAKE_STEP = 50;
const LINE_COUNT = 25;
const START_WALLET = 12500;
const BIG_WIN_MULT = 20;
const SYMBOL_ROOT = "../../../design/assets/slot/";

const START_GRID = [
  ["SEVEN", "WILD", "ACE"],
  ["BELL", "SCATTER", "KING"],
  ["COIN", "BONUS", "QUEEN"],
  ["BAR", "TEN", "JACK"],
  ["SEVEN", "ACE", "COIN"],
];

const BIG_WIN_STOPS = [17, 16, 16, 16, 16];

let wallet = START_WALLET;
let totalBet = MIN_BET;
let spinning = false;
let turbo = false;
let autoLeft = 0;
let freeSpins = 0;
let lastWin = 0;
let grid = START_GRID.map((col) => col.slice());
let firstSpin = true;

const reelsEl = document.getElementById("reels");
const toast = document.getElementById("toast");
const bigWin = document.getElementById("big-win");
const autoPicks = document.getElementById("auto-picks");

function symbolOf(id) {
  return SYMBOLS.find((item) => item.id === id);
}

function formatNum(n) {
  return Number(n).toLocaleString("vi-VN");
}

function setToast(msg) {
  toast.textContent = msg;
}

function lineBet() {
  return totalBet / LINE_COUNT;
}

function syncMobileClass() {
  document.querySelector(".slot").classList.toggle("is-mobile", isMobileView());
}

function windowFromStop(reel, stop) {
  const strip = STRIPS[reel];
  return [0, 1, 2].map((row) => strip[(stop + row) % strip.length]);
}

function renderSymbolList() {
  const list = document.getElementById("symbol-list");
  list.innerHTML = "";
  SYMBOLS.forEach((item) => {
    const li = document.createElement("li");
    li.innerHTML = `<img src="${SYMBOL_ROOT}${item.file}.svg" alt=""><div><strong>${item.name}</strong><small>${item.kind}</small></div>`;
    list.appendChild(li);
  });
}

function renderReels() {
  reelsEl.innerHTML = "";
  for (let col = 0; col < 5; col += 1) {
    const reel = document.createElement("div");
    reel.className = "reel";
    reel.dataset.reel = String(col);
    reel.setAttribute("role", "row");
    for (let row = 0; row < 3; row += 1) {
      const id = grid[col][row];
      const meta = symbolOf(id);
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.col = String(col);
      cell.dataset.row = String(row);
      cell.dataset.symbol = id;
      if (id === "WILD") cell.classList.add("is-wild");
      if (id === "SCATTER") cell.classList.add("is-scatter");
      if (id === "BONUS") cell.classList.add("is-bonus");
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-label", `${meta.name}, cột ${col + 1}, hàng ${row + 1}`);
      const img = document.createElement("img");
      img.src = `${SYMBOL_ROOT}${meta.file}.svg`;
      img.alt = meta.name;
      cell.appendChild(img);
      reel.appendChild(cell);
    }
    reelsEl.appendChild(reel);
  }
}

function renderWallet() {
  document.getElementById("wallet").textContent = formatXu(wallet);
  document.getElementById("total-bet").textContent = formatNum(totalBet);
  document.getElementById("line-bet").textContent = formatNum(lineBet());
  document.getElementById("bet-label").textContent = `${formatNum(totalBet)} xu`;
  document.getElementById("last-win").textContent = formatNum(lastWin);
  document.getElementById("free-spins").textContent = String(freeSpins);
}

function countId(id) {
  return grid.flat().filter((item) => item === id).length;
}

function evaluateLine(rows) {
  const cells = rows.map((row, col) => grid[col][row]);
  if (cells[0] === "SCATTER" || cells[0] === "BONUS") return null;
  let pay = cells.find((id) => id !== "WILD");
  if (!pay) pay = "WILD";
  if (pay === "SCATTER" || pay === "BONUS") return null;
  let count = 0;
  for (const id of cells) {
    if (id === pay || (id === "WILD" && pay !== "SCATTER" && pay !== "BONUS")) count += 1;
    else break;
  }
  const mult = PAYTABLE[pay] && PAYTABLE[pay][count];
  if (!mult) return null;
  return { pay, count, win: lineBet() * mult, rows };
}

function evaluateSpin() {
  const lineWins = PAYLINES.map(evaluateLine).filter(Boolean);
  let lineTotal = lineWins.reduce((sum, item) => sum + item.win, 0);
  const scatters = countId("SCATTER");
  const bonuses = countId("BONUS");
  let scatterPay = 0;
  let addedFree = 0;
  if (scatters === 3) {
    scatterPay = 2 * totalBet;
    addedFree = 10;
  } else if (scatters === 4) {
    scatterPay = 10 * totalBet;
    addedFree = 15;
  } else if (scatters >= 5) {
    scatterPay = 50 * totalBet;
    addedFree = 20;
  }
  let bonusPay = 0;
  if (bonuses >= 3) {
    const table = [5, 8, 10, 12, 20];
    bonusPay = table[Math.floor(Math.random() * table.length)] * totalBet;
  }
  const fsMult = freeSpins > 0 ? 2 : 1;
  const total = (lineTotal + scatterPay + bonusPay) * fsMult;
  return { lineWins, total, scatters, bonuses, addedFree, scatterPay, bonusPay };
}

function highlightWins(result) {
  document.querySelectorAll(".cell").forEach((cell) => cell.classList.remove("is-win"));
  result.lineWins.forEach((win) => {
    win.rows.forEach((row, col) => {
      if (col < win.count) {
        const cell = document.querySelector(`.cell[data-col="${col}"][data-row="${row}"]`);
        if (cell) cell.classList.add("is-win");
      }
    });
  });
  if (result.scatters >= 3) {
    document.querySelectorAll('.cell[data-symbol="SCATTER"]').forEach((cell) => cell.classList.add("is-win"));
  }
  if (result.bonuses >= 3) {
    document.querySelectorAll('.cell[data-symbol="BONUS"]').forEach((cell) => cell.classList.add("is-win"));
  }
}

function showBigWin(amount) {
  document.getElementById("big-win-amount").textContent = `+ ${formatNum(amount)} xu`;
  bigWin.hidden = false;
  document.body.classList.add("win-open");
}

function hideBigWin() {
  bigWin.hidden = true;
  document.body.classList.remove("win-open");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickStops() {
  if (firstSpin) {
    firstSpin = false;
    return BIG_WIN_STOPS.slice();
  }
  return STRIPS.map((strip) => Math.floor(Math.random() * strip.length));
}

async function spinOnce() {
  if (spinning) return;
  const paid = freeSpins <= 0;
  if (paid && wallet < totalBet) {
    setToast("Không đủ xu ảo để quay.");
    autoLeft = 0;
    document.getElementById("btn-auto").setAttribute("aria-pressed", "false");
    return;
  }
  spinning = true;
  document.getElementById("btn-spin").disabled = true;
  document.getElementById("spin-state").textContent = turbo ? "Turbo" : "Đang quay";
  if (paid) wallet -= totalBet;
  if (freeSpins > 0) freeSpins -= 1;
  renderWallet();

  const reels = [...document.querySelectorAll(".reel")];
  reels.forEach((reel) => reel.classList.add("is-spinning"));
  const stops = pickStops();
  const base = turbo ? 180 : 520;
  const gap = turbo ? 70 : 180;

  for (let col = 0; col < 5; col += 1) {
    await sleep(col === 0 ? base : gap);
    grid[col] = windowFromStop(col, stops[col]);
    const reel = reels[col];
    reel.classList.remove("is-spinning");
    [...reel.children].forEach((cell, row) => {
      const id = grid[col][row];
      const meta = symbolOf(id);
      cell.dataset.symbol = id;
      cell.className = "cell";
      if (id === "WILD") cell.classList.add("is-wild");
      if (id === "SCATTER") cell.classList.add("is-scatter");
      if (id === "BONUS") cell.classList.add("is-bonus");
      cell.querySelector("img").src = `${SYMBOL_ROOT}${meta.file}.svg`;
      cell.querySelector("img").alt = meta.name;
      cell.setAttribute("aria-label", `${meta.name}, cột ${col + 1}, hàng ${row + 1}`);
    });
  }

  const result = evaluateSpin();
  lastWin = result.total;
  wallet += result.total;
  if (result.addedFree) freeSpins += result.addedFree;
  highlightWins(result);
  renderWallet();

  if (result.total > 0) {
    document.getElementById("result-label").textContent = `Thắng ${formatNum(result.total)} xu`;
    setToast(result.addedFree ? `Scatter mở ${result.addedFree} Free Spins.` : "Có đường thắng.");
  } else {
    document.getElementById("result-label").textContent = "Không trúng line.";
    setToast("Lượt này không thắng.");
  }

  document.getElementById("spin-state").textContent = freeSpins > 0 ? `Free Spins ${freeSpins}` : "Sẵn sàng";
  spinning = false;
  document.getElementById("btn-spin").disabled = false;

  if (result.total >= totalBet * BIG_WIN_MULT) {
    showBigWin(result.total);
    autoLeft = 0;
    document.getElementById("btn-auto").setAttribute("aria-pressed", "false");
    return;
  }

  if (autoLeft > 0 || freeSpins > 0) {
    if (autoLeft > 0) autoLeft -= 1;
    if (autoLeft === 0 && freeSpins === 0) {
      document.getElementById("btn-auto").setAttribute("aria-pressed", "false");
      autoPicks.hidden = true;
    }
    await sleep(turbo ? 120 : 280);
    if (!bigWin.hidden) return;
    if (autoLeft > 0 || freeSpins > 0) spinOnce();
  }
}

document.getElementById("btn-spin").addEventListener("click", () => {
  hideBigWin();
  spinOnce();
});

document.getElementById("btn-turbo").addEventListener("click", (event) => {
  turbo = !turbo;
  event.currentTarget.setAttribute("aria-pressed", String(turbo));
  event.currentTarget.classList.toggle("is-on", turbo);
  setToast(turbo ? "Turbo bật: cuộn dừng nhanh hơn." : "Turbo tắt.");
});

document.getElementById("btn-auto").addEventListener("click", () => {
  autoPicks.hidden = !autoPicks.hidden;
});

document.querySelectorAll("[data-auto]").forEach((btn) => {
  btn.addEventListener("click", () => {
    autoLeft = Number(btn.dataset.auto);
    document.getElementById("btn-auto").setAttribute("aria-pressed", "true");
    autoPicks.hidden = true;
    setToast(`Auto ${autoLeft} vòng.`);
    if (!spinning) spinOnce();
  });
});

document.getElementById("btn-auto-stop").addEventListener("click", () => {
  autoLeft = 0;
  document.getElementById("btn-auto").setAttribute("aria-pressed", "false");
  autoPicks.hidden = true;
  setToast("Đã dừng Auto.");
});

document.getElementById("btn-bet-down").addEventListener("click", () => {
  if (spinning) return;
  totalBet = Math.max(MIN_BET, totalBet - STAKE_STEP);
  renderWallet();
});

document.getElementById("btn-bet-up").addEventListener("click", () => {
  if (spinning) return;
  totalBet = Math.min(MAX_BET, totalBet + STAKE_STEP);
  renderWallet();
});

bigWin.addEventListener("click", hideBigWin);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideBigWin();
});

document.addEventListener("viewportchange", syncMobileClass);
window.addEventListener("resize", syncMobileClass);

renderSymbolList();
renderReels();
renderWallet();
syncMobileClass();

if (new URLSearchParams(location.search).get("demo") === "bigwin") {
  showBigWin(46000);
}
