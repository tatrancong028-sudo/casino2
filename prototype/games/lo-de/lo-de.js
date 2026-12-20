const RESULTS_27 = [
  ["Đặc biệt", "58245"],
  ["Nhất", "91307"],
  ["Nhì", "20418  77645"],
  ["Ba", "11832  45091  67204  30918  88540  12607"],
  ["Tư", "4412  9081  2734  6509"],
  ["Năm", "1180  4521  9073  3348  7612  2095"],
  ["Sáu", "418  905  273"],
  ["Bảy", "45  12  90  07"],
];

const RESULTS_18 = [
  ["Tám", "45"],
  ["Bảy", "812"],
  ["Sáu", "4412  9081  2734"],
  ["Năm", "6509"],
  ["Tư", "11802  45217  90733  33481  76120  20955  67340"],
  ["Ba", "20418  77645"],
  ["Nhì", "91307"],
  ["Nhất", "58245"],
  ["Đặc biệt", "193845"],
];

const selected = new Set();
const cart = [];
let board = "27";

const toast = document.getElementById("toast");

function setToast(msg) {
  toast.textContent = msg;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function renderBoard() {
  const root = document.getElementById("board");
  root.innerHTML = "";
  for (let i = 0; i < 100; i += 1) {
    const code = pad(i);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = code;
    btn.dataset.num = code;
    btn.setAttribute("aria-pressed", selected.has(code) ? "true" : "false");
    if (selected.has(code)) btn.classList.add("is-on");
    btn.addEventListener("click", () => {
      if (selected.has(code)) selected.delete(code);
      else selected.add(code);
      renderBoard();
    });
    root.appendChild(btn);
  }
}

function fillQuick() {
  const head = document.getElementById("quick-head");
  const tail = document.getElementById("quick-tail");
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

function selectHead(d) {
  selected.clear();
  for (let i = 0; i < 10; i += 1) selected.add(`${d}${i}`);
  renderBoard();
  setToast(`Đã chọn đầu ${d}: ${d}0–${d}9.`);
}

function selectTail(d) {
  selected.clear();
  for (let i = 0; i < 10; i += 1) selected.add(`${i}${d}`);
  renderBoard();
  setToast(`Đã chọn đuôi ${d}.`);
}

function selectParity(even) {
  selected.clear();
  for (let i = 0; i < 100; i += 1) {
    if ((i % 2 === 0) === even) selected.add(pad(i));
  }
  renderBoard();
  setToast(even ? "Đã chọn các số chẵn." : "Đã chọn các số lẻ.");
}

function pricePerPoint() {
  const type = document.getElementById("bet-type").value;
  const ky = document.getElementById("ky").value;
  if (type === "bao2") return ky === "MN" || ky === "MT" ? 1800 : 2300;
  return 100;
}

function renderCart() {
  const list = document.getElementById("cart");
  if (!cart.length) {
    list.innerHTML = "<li>Chưa có dòng vé.</li>";
    document.getElementById("cart-total").textContent = "0 xu";
    return;
  }
  list.innerHTML = cart
    .map((line) => `<li><span>${line.type} · ${line.nums.join(" ")}</span><span class="mono">${line.points} điểm</span></li>`)
    .join("");
  const total = cart.reduce((sum, line) => sum + line.cost, 0);
  document.getElementById("cart-total").textContent = formatXu(total);
}

function renderResults() {
  const rows = board === "27" ? RESULTS_27 : RESULTS_18;
  document.getElementById("results").innerHTML = `
    <table>
      <thead><tr><th>Giải</th><th>Số</th></tr></thead>
      <tbody>
        ${rows.map(([name, nums]) => `<tr><th>${name}</th><td class="nums">${nums}</td></tr>`).join("")}
      </tbody>
    </table>
  `;
}

document.querySelectorAll("[data-quick]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.quick === "even") selectParity(true);
    if (btn.dataset.quick === "odd") selectParity(false);
    if (btn.dataset.quick === "clear") {
      selected.clear();
      renderBoard();
      setToast("Đã bỏ chọn số.");
    }
  });
});

document.getElementById("btn-add").addEventListener("click", () => {
  const typed = document.getElementById("quick-input").value.trim();
  if (typed) {
    typed.split(/[\s,]+/).forEach((token) => {
      if (/^\d{1,2}$/.test(token)) selected.add(token.padStart(2, "0"));
    });
    renderBoard();
  }
  if (!selected.size) {
    setToast("Chọn số trên bảng hoặc nhập nhanh.");
    return;
  }
  const typeSel = document.getElementById("bet-type");
  const type = typeSel.options[typeSel.selectedIndex].text;
  const points = Math.max(1, Number(document.getElementById("points").value) || 1);
  const nums = [...selected].sort();
  cart.push({ type, nums, points, cost: pricePerPoint() * points * (typeSel.value === "bao2" ? nums.length : 1) });
  renderCart();
  setToast(`Đã thêm ${nums.length} số vào giỏ.`);
});

document.getElementById("btn-submit").addEventListener("click", () => {
  if (!cart.length) {
    setToast("Giỏ vé đang trống.");
    return;
  }
  setToast("Prototype ghi nhận vé mẫu. Không khóa xu, không gọi API.");
});

document.querySelectorAll("[data-board]").forEach((btn) => {
  btn.addEventListener("click", () => {
    board = btn.dataset.board;
    document.querySelectorAll("[data-board]").forEach((b) => b.classList.toggle("is-active", b === btn));
    renderResults();
  });
});

document.getElementById("ky").addEventListener("change", (e) => {
  const v = e.target.value;
  if (v === "MN" || v === "MT") {
    board = "18";
  } else {
    board = "27";
  }
  document.querySelectorAll("[data-board]").forEach((b) => b.classList.toggle("is-active", b.dataset.board === board));
  renderResults();
});

document.addEventListener("viewportchange", () => {
  document.querySelector(".lode").classList.toggle("is-mobile", isMobileView());
});

fillQuick();
renderBoard();
renderCart();
renderResults();
document.querySelector(".lode").classList.toggle("is-mobile", isMobileView());
