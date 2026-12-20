const GAMES = [
  {
    id: "baccarat",
    name: "Baccarat",
    group: "bai",
    blurb: "Player, Banker, Tie",
    online: 186,
    visual: "cards",
    cards: ["as", "kh"],
    stakes: [
      { name: "Bàn thường", min: 2000, max: 20000 },
      { name: "Bàn trung", min: 10000, max: 100000 },
      { name: "Bàn cao", min: 50000, max: 500000 }
    ]
  },
  {
    id: "poker",
    name: "Poker",
    group: "bai",
    blurb: "Texas Hold'em 6–9 ghế",
    online: 142,
    visual: "cards",
    cards: ["ah", "kd"],
    stakes: [
      { name: "Buy-in thấp", min: 4000, max: 10000 },
      { name: "Buy-in trung", min: 20000, max: 50000 },
      { name: "Buy-in cao", min: 80000, max: 200000 }
    ]
  },
  {
    id: "tien-len",
    name: "Tiến Lên",
    group: "bai",
    blurb: "Miền Nam, 4 người",
    online: 268,
    visual: "cards",
    cards: ["3s", "2h"],
    stakes: [
      { name: "Mức 1.000", min: 1000, max: 1000 },
      { name: "Mức 5.000", min: 5000, max: 5000 },
      { name: "Mức 20.000", min: 20000, max: 20000 }
    ]
  },
  {
    id: "ba-cay",
    name: "Ba Cây",
    group: "bai",
    blurb: "36 lá, có Chương",
    online: 97,
    visual: "cards",
    cards: ["ad", "9c"],
    stakes: [
      { name: "Mức 1.000", min: 1000, max: 1000 },
      { name: "Mức 5.000", min: 5000, max: 5000 },
      { name: "Mức 10.000", min: 10000, max: 10000 }
    ]
  },
  {
    id: "tai-xiu",
    name: "Tài Xỉu",
    group: "mini",
    blurb: "Phiên 60 giây",
    online: 812,
    visual: "dice",
    dice: ["2", "5", "6"],
    stakes: [
      { name: "Bàn 1.000", min: 1000, max: 20000 },
      { name: "Bàn 5.000", min: 5000, max: 100000 },
      { name: "Bàn 10.000", min: 10000, max: 200000 }
    ]
  },
  {
    id: "xoc-dia",
    name: "Xóc Đĩa",
    group: "mini",
    blurb: "6 cửa, phiên 45 giây",
    online: 354,
    visual: "discs",
    stakes: [
      { name: "Bàn 1.000", min: 1000, max: 20000 },
      { name: "Bàn 5.000", min: 5000, max: 80000 },
      { name: "Bàn 10.000", min: 10000, max: 150000 }
    ]
  },
  {
    id: "bau-cua",
    name: "Bầu Cua",
    group: "mini",
    blurb: "6 linh vật",
    online: 429,
    visual: "mascots",
    stakes: [
      { name: "Bàn 500", min: 500, max: 10000 },
      { name: "Bàn 2.000", min: 2000, max: 40000 },
      { name: "Bàn 5.000", min: 5000, max: 80000 }
    ]
  },
  {
    id: "slot",
    name: "Slot",
    group: "slot",
    blurb: "3x5, 25 dòng",
    online: 501,
    visual: "slot",
    stakes: [
      { name: "100 xu / vòng", min: 100, max: 100 },
      { name: "500 xu / vòng", min: 500, max: 500 },
      { name: "1.000 xu / vòng", min: 1000, max: 1000 }
    ]
  },
  {
    id: "lo-de",
    name: "Lô Đề",
    group: "lode",
    blurb: "3 miền và quay nhanh",
    online: 276,
    visual: "lotto",
    stakes: [
      { name: "1.000 xu / điểm", min: 1000, max: 1000 },
      { name: "5.000 xu / điểm", min: 5000, max: 5000 },
      { name: "10.000 xu / điểm", min: 10000, max: 10000 }
    ]
  }
];

const GROUP_ORDER = ["bai", "mini", "slot", "lode"];
const formatXu = (value) => new Intl.NumberFormat("vi-VN").format(value);

function stakeLabel(game) {
  const mins = game.stakes.map((row) => row.min);
  const lowest = Math.min(...mins);
  const highest = Math.max(...game.stakes.map((row) => row.max));
  if (lowest === highest) return `${formatXu(lowest)} xu`;
  return `${formatXu(lowest)} – ${formatXu(highest)} xu`;
}

function visualMarkup(game) {
  if (game.visual === "cards") {
    return `<div class="art art--cards">${game.cards
      .map((code) => `<img src="../../design/assets/cards/${code}.svg" alt="">`)
      .join("")}</div>`;
  }
  if (game.visual === "dice") {
    return `<div class="art art--dice" aria-hidden="true">${game.dice
      .map((face) => `<span>${face}</span>`)
      .join("")}</div>`;
  }
  if (game.visual === "discs") {
    return `<div class="art art--discs" aria-hidden="true"><span class="is-red"></span><span></span><span class="is-red"></span><span></span></div>`;
  }
  if (game.visual === "mascots") {
    const icons = ["bau", "cua", "tom", "ca", "ga", "nai"];
    return `<div class="art art--mascots">${icons
      .map((name) => `<img src="../../design/assets/mascots/${name}.svg" alt="">`)
      .join("")}</div>`;
  }
  if (game.visual === "slot") {
    return `<div class="art art--slot" aria-hidden="true"><span>7</span><span>★</span><span>7</span></div>`;
  }
  return `<div class="art art--lotto" aria-hidden="true"><span>27</span><span>68</span><span>09</span></div>`;
}

function cardMarkup(game) {
  const chips = game.stakes
    .map((row) => `<li>${row.name}</li>`)
    .join("");
  return `
    <article class="game" data-game="${game.id}" data-group="${game.group}">
      <div class="game__art">${visualMarkup(game)}</div>
      <div class="game__body">
        <div class="game__title">
          <h2>${game.name}</h2>
          <p class="game__online"><span>${formatXu(game.online)}</span> online</p>
        </div>
        <p class="game__blurb">${game.blurb}</p>
        <p class="game__stakes-label">Mức bàn</p>
        <p class="game__stakes mono">${stakeLabel(game)}</p>
        <ul class="game__chips">${chips}</ul>
        <button type="button" class="primary" data-open="${game.id}">Xem mức bàn</button>
      </div>
    </article>
  `;
}

function renderGames() {
  for (const group of GROUP_ORDER) {
    const root = document.getElementById(`grid-${group}`);
    root.innerHTML = GAMES.filter((game) => game.group === group).map(cardMarkup).join("");
  }
}

function setGroup(group) {
  document.querySelectorAll(".group-chip").forEach((chip) => {
    const active = chip.dataset.group === group;
    chip.classList.toggle("is-active", active);
    if (active) chip.scrollIntoView({ inline: "center", block: "nearest" });
  });
  document.querySelectorAll(".group").forEach((section) => {
    const show = group === "all" || section.dataset.group === group;
    section.hidden = !show;
  });
  const heading = document.querySelector(".group:not([hidden]) h1");
  if (heading) heading.scrollIntoView({ block: "nearest" });
}

function openTables(gameId) {
  const game = GAMES.find((item) => item.id === gameId);
  if (!game) return;
  document.getElementById("tables-title").textContent = `Mức bàn ${game.name}`;
  document.getElementById("tables-lead").textContent = `${game.blurb}. Chọn mức trước khi vào bàn.`;
  document.getElementById("tables-list").innerHTML = game.stakes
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
  document.getElementById("tables-dialog").showModal();
}

const pools = {
  "tai-xiu": 1248600,
  slot: 3812450,
  "xoc-dia": 864220,
  "bau-cua": 512080,
  baccarat: 1090340
};

function tickJackpot() {
  for (const [key, value] of Object.entries(pools)) {
    const bump = 40 + Math.floor(Math.random() * 180);
    pools[key] = value + bump;
    const node = document.getElementById(`jp-${key}`);
    if (node) node.textContent = formatXu(pools[key]);
  }
  const online = document.getElementById("online-count");
  const current = Number(online.textContent.replace(/\./g, ""));
  online.textContent = formatXu(Math.max(2200, current + Math.floor(Math.random() * 7) - 3));
}

function syncStickyOffset() {
  const topbar = document.querySelector(".topbar");
  document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`);
}

renderGames();
syncStickyOffset();
window.addEventListener("resize", syncStickyOffset);

document.querySelectorAll(".group-chip").forEach((chip) => {
  chip.addEventListener("click", () => setGroup(chip.dataset.group));
});

document.getElementById("lobby-main").addEventListener("click", (event) => {
  const button = event.target.closest("[data-open]");
  if (button) openTables(button.dataset.open);
});

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!reduceMotion) {
  window.setInterval(tickJackpot, 1200);
} else {
  tickJackpot();
}
