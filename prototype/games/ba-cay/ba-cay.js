const SEATS = [
  { id: 1, name: "Khoa", chuong: true, main: 0, ga: true, cards: ["back", "back", "back"], show: ["9d", "9h", "2c"] },
  { id: 2, name: "Bạn", chuong: false, main: 50, ga: true, cards: ["back", "back", "back"], show: ["ad", "3s", "4c"] },
  { id: 3, name: "Lan", chuong: false, main: 20, ga: true, cards: ["back", "back", "back"], show: ["8h", "7d", "3c"] },
  { id: 4, name: "Huy", chuong: false, main: 30, ga: false, cards: ["back", "back", "back"], show: ["as", "9c", "2d"] },
  { id: 5, name: "Trang", chuong: false, main: 10, ga: true, cards: ["back", "back", "back"], show: ["5s", "5h", "5d"] },
  { id: 6, name: "Minh", chuong: false, main: 40, ga: true, cards: ["back", "back", "back"], show: ["6c", "6h", "8s"] },
  { id: 7, name: "Vy", chuong: false, main: 0, ga: true, cards: ["back", "back", "back"], show: ["2h", "4d", "7s"] },
  { id: 8, name: "Phúc", chuong: false, main: 15, ga: true, cards: ["back", "back", "back"], show: ["3d", "3h", "9s"] },
];

let flipped = false;
let gaTotal = 70;
const invites = [
  { from: "Lan", to: "Bạn", amount: 20, status: "Chờ nhận" },
];

const toast = document.getElementById("toast");

function setToast(msg) {
  toast.textContent = msg;
}

function renderSeats() {
  const root = document.getElementById("seats");
  root.innerHTML = "";
  SEATS.forEach((seat) => {
    const el = document.createElement("article");
    el.className = "bc3-seat";
    if (seat.chuong) el.classList.add("is-chuong");
    if (seat.name === "Bạn") el.classList.add("is-hero");
    const cards = (flipped ? seat.show : seat.cards)
      .map((code) => {
        const down = code === "back";
        return `<img class="card card--xs" src="${cardSrc(down ? "as" : code, down)}" alt="${cardAlt(code, down)}">`;
      })
      .join("");
    el.innerHTML = `
      <div class="bc3-seat__top">
        <p class="bc3-seat__name">Ghế ${seat.id} · ${seat.name}</p>
        ${seat.chuong ? '<span class="pill">Chương</span>' : ""}
      </div>
      <p class="bc3-seat__meta">Cược ${seat.main} · ${seat.ga ? "Có gà" : "Không gà"}</p>
      <div class="bc3-seat__cards">${cards}</div>
    `;
    root.appendChild(el);
  });
  document.getElementById("chuong-name").textContent = "Ghế 1 · Khoa";
  document.getElementById("ga-total").textContent = formatXu(gaTotal);
}

function renderInvites() {
  const list = document.getElementById("side-list");
  list.innerHTML = invites
    .map((item) => `<li>${item.from} mời ${item.to} · ${item.amount} xu · ${item.status}</li>`)
    .join("");
  const sel = document.getElementById("side-target");
  sel.innerHTML = SEATS.filter((s) => s.name !== "Bạn" && !s.chuong)
    .map((s) => `<option value="${s.name}">Ghế ${s.id} · ${s.name}</option>`)
    .join("");
}

document.getElementById("btn-invite").addEventListener("click", () => {
  const to = document.getElementById("side-target").value;
  const amount = Number(document.getElementById("side-amount").value) || 10;
  invites.push({ from: "Bạn", to, amount, status: "Đã gửi" });
  renderInvites();
  setToast(`Đã mời ${to} cược biên ${amount} xu.`);
});

document.getElementById("btn-accept").addEventListener("click", () => {
  const pending = invites.find((item) => item.status === "Chờ nhận");
  if (!pending) {
    setToast("Không còn lời mời biên đang chờ.");
    return;
  }
  pending.status = "Đã nhận";
  renderInvites();
  setToast(`Đã nhận biên ${pending.amount} xu với ${pending.from}.`);
});

document.getElementById("btn-main").addEventListener("click", () => {
  SEATS[1].main = 50;
  renderSeats();
  setToast("Cược chính 50 xu với Chương.");
});

document.getElementById("btn-ga").addEventListener("click", () => {
  if (!SEATS[1].ga) {
    SEATS[1].ga = true;
    gaTotal += 10;
  }
  renderSeats();
  setToast(`Tổng gà hiện tại ${formatXu(gaTotal)}.`);
});

document.getElementById("btn-flip").addEventListener("click", () => {
  flipped = !flipped;
  renderSeats();
  setToast(flipped ? "Đã lật 3 lá mẫu từng ghế." : "Úp lại bài mẫu.");
});

document.addEventListener("viewportchange", () => {
  document.querySelector(".bacay").classList.toggle("is-mobile", isMobileView());
});

renderSeats();
renderInvites();
document.querySelector(".bacay").classList.toggle("is-mobile", isMobileView());
