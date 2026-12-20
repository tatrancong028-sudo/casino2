const SPOTS = ["PLAYER", "BANKER", "TIE", "PLAYER_PAIR", "BANKER_PAIR"];
const HISTORY = ["B", "P", "P", "B", "T", "B", "B", "P", "B", "P", "P", "P", "B", "T", "P", "B", "B", "B", "P", "B", "P", "T", "P", "P", "B"];

const SAMPLE_DEAL = {
  player: ["8h", "kd", "3c"],
  banker: ["9s", "7d"],
  playerScore: 1,
  bankerScore: 6,
};

let chip = 10;
let bets = Object.fromEntries(SPOTS.map((s) => [s, 0]));
let zoom = 1;
let timer = 25;
let timerId = null;

const toast = document.getElementById("toast");

function setToast(msg) {
  toast.textContent = msg;
}

function renderBets() {
  $$(".spot").forEach((spot) => {
    const key = spot.dataset.spot;
    spot.querySelector("[data-amt]").textContent = bets[key].toLocaleString("vi-VN");
    spot.classList.toggle("is-on", bets[key] > 0);
  });
}

function fillRoad(el, marks, cols, rows) {
  el.innerHTML = "";
  const cells = cols * rows;
  for (let i = 0; i < cells; i += 1) {
    const span = document.createElement("span");
    span.className = marks[i] || "mark-empty";
    el.appendChild(span);
  }
}

function buildRoads() {
  const bead = [];
  HISTORY.forEach((r) => bead.push(r === "P" ? "mark-p" : r === "B" ? "mark-b" : "mark-t"));
  fillRoad(document.getElementById("road-bead"), bead, 12, 6);

  const big = [];
  let col = [];
  let last = null;
  HISTORY.forEach((r) => {
    if (r === "T") return;
    if (last && r !== last) {
      big.push(...col);
      col = [];
    }
    col.push(r === "P" ? "mark-ring-p" : "mark-ring-b");
    last = r;
  });
  big.push(...col);
  fillRoad(document.getElementById("road-big"), big, 16, 6);

  const eye = HISTORY.filter((r) => r !== "T").map((r, i) => (i % 3 === 0 ? (r === "P" ? "mark-ring-p" : "mark-ring-b") : r === "P" ? "mark-dot-b" : "mark-dot-p"));
  fillRoad(document.getElementById("road-eye"), eye, 18, 6);

  const small = HISTORY.filter((r) => r !== "T").map((r, i) => (i % 2 === 0 ? (r === "P" ? "mark-dot-p" : "mark-dot-b") : r === "P" ? "mark-dot-b" : "mark-dot-p"));
  fillRoad(document.getElementById("road-small"), small, 18, 6);

  const roach = HISTORY.filter((r) => r !== "T").map((r, i) => (i % 2 === 0 ? (r === "P" ? "mark-slash-p" : "mark-slash-b") : r === "P" ? "mark-slash-b" : "mark-slash-p"));
  fillRoad(document.getElementById("road-roach"), roach, 18, 6);
}

function applyZoom() {
  const body = document.getElementById("roads-body");
  body.style.transform = `scale(${zoom})`;
  body.style.width = `${100 / zoom}%`;
  document.getElementById("roads-zoom-label").textContent = `${Math.round(zoom * 100)}%`;
}

function renderCards(target, codes) {
  target.innerHTML = "";
  codes.forEach((code) => target.appendChild(cardImg(code)));
}

function tick() {
  timer -= 1;
  if (timer < 0) timer = 25;
  document.getElementById("timer").textContent = `${timer}s`;
}

$$(".chip-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    chip = Number(btn.dataset.chip);
    $$(".chip-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
  });
});

$$(".spot").forEach((spot) => {
  spot.addEventListener("click", () => {
    const key = spot.dataset.spot;
    bets[key] += chip;
    renderBets();
    setToast(`Đặt ${formatXu(chip)} vào ${spot.querySelector("span").textContent}.`);
  });
});

document.getElementById("btn-clear").addEventListener("click", () => {
  bets = Object.fromEntries(SPOTS.map((s) => [s, 0]));
  renderBets();
  setToast("Đã xóa cược trên bàn.");
});

document.getElementById("btn-confirm").addEventListener("click", () => {
  const total = SPOTS.reduce((sum, key) => sum + bets[key], 0);
  if (!total) {
    setToast("Chọn ít nhất một cửa trước khi xác nhận.");
    return;
  }
  setToast(`Prototype ghi nhận tổng ${formatXu(total)}. Không gọi backend.`);
});

document.getElementById("btn-deal").addEventListener("click", () => {
  renderCards(document.getElementById("player-cards"), SAMPLE_DEAL.player);
  renderCards(document.getElementById("banker-cards"), SAMPLE_DEAL.banker);
  document.getElementById("player-score").textContent = String(SAMPLE_DEAL.playerScore);
  document.getElementById("banker-score").textContent = String(SAMPLE_DEAL.bankerScore);
  document.getElementById("phase-label").textContent = "Kết quả mẫu";
  document.getElementById("player-hand").classList.remove("is-win");
  document.getElementById("banker-hand").classList.add("is-win");
  setToast("Banker thắng 6 điểm. Cửa Banker minh họa trả 0.5, Player/Banker không thu 5%.");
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

document.addEventListener("viewportchange", () => {
  document.querySelector(".baccarat").classList.toggle("is-mobile", isMobileView());
});

buildRoads();
renderBets();
applyZoom();
timerId = setInterval(tick, 1000);
document.querySelector(".baccarat").classList.toggle("is-mobile", isMobileView());
void timerId;
