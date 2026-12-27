const PLAYERS = [
  { name: "Bạn", stack: 1240, bet: 40, cards: ["ah", "kd"], status: "hero" },
  { name: "Minh", stack: 980, bet: 40, cards: ["back", "back"], status: "in" },
  { name: "Lan", stack: 1560, bet: 0, cards: ["back", "back"], status: "fold" },
  { name: "Huy", stack: 720, bet: 80, cards: ["back", "back"], status: "in" },
  { name: "Trang", stack: 2100, bet: 0, cards: [], status: "empty" },
  { name: "Khoa", stack: 640, bet: 40, cards: ["back", "back"], status: "in" },
  { name: "Vy", stack: 1880, bet: 0, cards: ["back", "back"], status: "in" },
  { name: "Phúc", stack: 430, bet: 0, cards: [], status: "empty" },
  { name: "Nhi", stack: 1110, bet: 40, cards: ["back", "back"], status: "in" },
];

const COMMUNITY = ["qs", "10h", "2c"];
const POT = 180;
const CALL = 40;

let seatCount = 9;
let viewSeat = 0;
let raiseTo = 60;

const toast = document.getElementById("toast");

function setToast(msg) {
  toast.textContent = msg;
}

function occupiedPlayers() {
  return PLAYERS.slice(0, seatCount);
}

function fillSeatSelect() {
  const sel = document.getElementById("view-seat");
  sel.innerHTML = "";
  occupiedPlayers().forEach((p, i) => {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = `Ghế ${i + 1} · ${p.status === "empty" ? "Trống" : p.name}`;
    sel.appendChild(opt);
  });
  if (viewSeat >= seatCount) viewSeat = 0;
  sel.value = String(viewSeat);
}

function seatPosition(index) {
  const n = seatCount;
  const rel = (index - viewSeat + n) % n;
  const angle = Math.PI / 2 + (rel * 2 * Math.PI) / n;
  const mobile = isMobileView();
  const rx = mobile ? 34 : 42;
  const ry = mobile ? 40 : 38;
  const x = 50 + rx * Math.cos(angle);
  const y = 50 + ry * Math.sin(angle);
  return { x, y };
}

function renderSeats() {
  const root = document.getElementById("seats");
  root.innerHTML = "";
  occupiedPlayers().forEach((player, index) => {
    const { x, y } = seatPosition(index);
    const seat = document.createElement("div");
    seat.className = "seat";
    if (index === viewSeat) seat.classList.add("is-hero");
    if (player.status === "fold") seat.classList.add("is-fold");
    if (player.status === "empty") seat.classList.add("is-empty");
    if (player.name === "Huy") seat.classList.add("is-turn");
    seat.style.left = `${x}%`;
    seat.style.top = `${y}%`;
    const cards = player.cards
      .map((code) => {
        const faceDown = code === "back" || (index !== viewSeat && player.status !== "empty");
        const shown = faceDown ? "as" : code;
        return `<img class="card" src="${cardSrc(shown, faceDown)}" alt="${cardAlt(shown, faceDown)}">`;
      })
      .join("");
    const dealer = index === 2 ? '<span class="dealer-btn" title="Dealer">D</span>' : "";
    seat.innerHTML = `
      <div class="seat__box">
        ${dealer}
        <p class="seat__name">${player.status === "empty" ? `Ghế ${index + 1}` : player.name}${index === viewSeat && player.name !== "Bạn" ? " · bạn" : ""}</p>
        <p class="seat__stack">${player.status === "empty" ? "Ngồi" : formatXu(player.stack)}</p>
        <p class="seat__bet">${player.status === "fold" ? "Fold" : player.bet ? `Cược ${player.bet}` : player.status === "empty" ? "" : "Chờ"}</p>
        <div class="seat__cards">${player.status === "empty" ? "" : cards}</div>
      </div>
    `;
    root.appendChild(seat);
  });
  const hero = occupiedPlayers()[viewSeat];
  document.getElementById("view-label").textContent = hero.status === "empty" ? `ghế ${viewSeat + 1}` : hero.name;
  document.getElementById("stack-label").textContent = hero.status === "empty" ? "Chưa ngồi" : formatXu(hero.stack);
  const slider = document.getElementById("raise-slider");
  slider.max = String(Math.max(40, hero.stack || 40));
}

function renderCommunity() {
  const root = document.getElementById("community");
  root.innerHTML = "";
  COMMUNITY.forEach((code) => root.appendChild(cardImg(code)));
  document.getElementById("pot").textContent = String(POT);
}

function setRaise(value, preset) {
  const hero = occupiedPlayers()[viewSeat];
  const max = Math.max(40, hero.stack || 40);
  raiseTo = Math.min(max, Math.max(40, Math.round(value / 10) * 10));
  document.getElementById("raise-slider").value = String(raiseTo);
  document.getElementById("raise-value").textContent = String(raiseTo);
  $$("[data-size]").forEach((btn) => btn.classList.toggle("is-active", btn.dataset.size === preset));
}

$$("[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const hero = occupiedPlayers()[viewSeat];
    const stack = hero.stack || 0;
    const map = {
      half: Math.floor(POT / 2) + CALL,
      twothird: Math.floor((POT * 2) / 3) + CALL,
      pot: POT + CALL,
      allin: stack,
    };
    setRaise(map[btn.dataset.size], btn.dataset.size);
    setToast(`Mức cược ${btn.textContent}: tố lên ${raiseTo} xu.`);
  });
});

document.getElementById("raise-slider").addEventListener("input", (e) => {
  setRaise(Number(e.target.value), "");
});

document.getElementById("btn-fold").addEventListener("click", () => setToast("Fold. Prototype không gửi lệnh backend."));
document.getElementById("btn-call").addEventListener("click", () => setToast(`Call ${CALL} xu.`));
document.getElementById("btn-raise").addEventListener("click", () => setToast(`Raise lên ${raiseTo} xu.`));

document.getElementById("seat-count").addEventListener("change", (e) => {
  seatCount = Number(e.target.value);
  fillSeatSelect();
  renderSeats();
});

document.getElementById("view-seat").addEventListener("change", (e) => {
  viewSeat = Number(e.target.value);
  renderSeats();
  setRaise(60, "");
});

document.addEventListener("viewportchange", () => {
  document.querySelector(".poker").classList.toggle("is-mobile", isMobileView());
  renderSeats();
});

window.addEventListener("resize", () => renderSeats());

fillSeatSelect();
renderCommunity();
renderSeats();
setRaise(60, "");
document.querySelector(".poker").classList.toggle("is-mobile", isMobileView());
