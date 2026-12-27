const RANK_ORDER = ["3", "4", "5", "6", "7", "8", "9", "10", "j", "q", "k", "a", "2"];
const SUIT_ORDER = ["s", "c", "d", "h"];

let hand = ["3s", "5d", "5h", "7c", "8s", "9h", "10d", "jc", "qh", "ks", "ad", "2c", "2h"];
const selected = new Set();
let sorted = false;

const toast = document.getElementById("toast");

function setToast(msg) {
  toast.textContent = msg;
}

function rankOf(code) {
  return code.slice(0, -1);
}

function suitOf(code) {
  return code.slice(-1);
}

function compareCards(a, b) {
  const rd = RANK_ORDER.indexOf(rankOf(a)) - RANK_ORDER.indexOf(rankOf(b));
  if (rd !== 0) return rd;
  return SUIT_ORDER.indexOf(suitOf(a)) - SUIT_ORDER.indexOf(suitOf(b));
}

function renderBacks() {
  $$(".tl-backs").forEach((row) => {
    const n = Number(row.dataset.count);
    row.innerHTML = "";
    for (let i = 0; i < n; i += 1) row.appendChild(cardImg("as", { faceDown: true, size: "xs" }));
  });
}

function renderTrick(codes, label) {
  const root = document.getElementById("trick-cards");
  root.innerHTML = "";
  codes.forEach((code) => root.appendChild(cardImg(code)));
  document.getElementById("trick-label").textContent = label;
}

function renderHand() {
  const root = document.getElementById("hand");
  root.innerHTML = "";
  hand.forEach((code) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.card = code;
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", selected.has(code) ? "true" : "false");
    btn.setAttribute("aria-label", cardAlt(code, false));
    if (selected.has(code)) btn.classList.add("is-selected");
    btn.appendChild(cardImg(code));
    btn.addEventListener("click", () => {
      if (selected.has(code)) selected.delete(code);
      else selected.add(code);
      renderHand();
    });
    root.appendChild(btn);
  });
}

function playChopFx() {
  const fx = document.getElementById("chop-fx");
  fx.hidden = false;
  renderTrick(["5d", "5h", "7c", "7s", "9h", "9c"], "Bài đang bàn: ba đôi thông chặt heo");
  setToast("Hiệu ứng chặt heo. Tiền chặt chỉ minh họa trên UI.");
  window.setTimeout(() => {
    fx.hidden = true;
  }, 1600);
}

document.getElementById("btn-sort").addEventListener("click", () => {
  hand = [...hand].sort(compareCards);
  sorted = true;
  renderHand();
  setToast("Đã xếp bài theo hạng 3 → 2, chất Bích → Cơ.");
});

document.getElementById("btn-play").addEventListener("click", () => {
  if (!selected.size) {
    setToast("Chọn ít nhất một lá rồi bấm Đánh.");
    return;
  }
  const cards = [...selected];
  renderTrick(cards, `Bạn đánh ${cards.length} lá`);
  hand = hand.filter((code) => !selected.has(code));
  selected.clear();
  renderHand();
  setToast("Đã đánh các lá đã chọn. Prototype không kiểm tra tổ hợp.");
});

document.getElementById("btn-pass").addEventListener("click", () => {
  selected.clear();
  renderHand();
  setToast("Bỏ lượt. Bạn chờ vòng sau.");
});

document.getElementById("btn-chop").addEventListener("click", playChopFx);

document.addEventListener("viewportchange", () => {
  document.querySelector(".tienlen").classList.toggle("is-mobile", isMobileView());
});

renderBacks();
renderTrick(["2h"], "Bài đang bàn: heo Cơ");
renderHand();
document.querySelector(".tienlen").classList.toggle("is-mobile", isMobileView());
void sorted;
