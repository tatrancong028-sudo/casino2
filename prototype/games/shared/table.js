const CARD_ROOT_DEPTH = document.documentElement.dataset.cardDepth || "3";
const CARD_BASE = `${"../".repeat(Number(CARD_ROOT_DEPTH))}design/assets/cards/`;

const SUIT_NAME = { s: "bích", h: "cơ", d: "rô", c: "chuồn" };
const RANK_NAME = {
  a: "Át",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  j: "J",
  q: "Q",
  k: "K",
};

function $(sel, root = document) {
  return root.querySelector(sel);
}

function $$(sel, root = document) {
  return [...root.querySelectorAll(sel)];
}

function formatXu(n) {
  return `${Number(n).toLocaleString("vi-VN")} xu`;
}

function cardSrc(code, faceDown) {
  return `${CARD_BASE}${faceDown ? "back" : code}.svg`;
}

function cardAlt(code, faceDown) {
  if (faceDown) return "Lá bài úp";
  const suit = code.slice(-1);
  const rank = code.slice(0, -1);
  return `${RANK_NAME[rank] || rank} ${SUIT_NAME[suit] || suit}`;
}

function cardImg(code, opts = {}) {
  const img = document.createElement("img");
  img.className = `card${opts.size ? ` card--${opts.size}` : ""}`;
  img.src = cardSrc(code, opts.faceDown);
  img.alt = cardAlt(code, opts.faceDown);
  img.draggable = false;
  return img;
}

function bindViewport() {
  const stage = document.getElementById("stage");
  if (!stage) return;
  $$("[data-viewport]").forEach((btn) => {
    if (!btn.classList.contains("chip")) return;
    btn.addEventListener("click", () => {
      const viewport = btn.dataset.viewport;
      stage.dataset.viewport = viewport;
      $$("[data-viewport].chip").forEach((chip) => {
        chip.classList.toggle("is-active", chip.dataset.viewport === viewport);
      });
      document.dispatchEvent(new CustomEvent("viewportchange", { detail: viewport }));
    });
  });
}

function isMobileView() {
  const stage = document.getElementById("stage");
  return stage?.dataset.viewport === "mobile" || window.matchMedia("(max-width: 767px)").matches;
}

bindViewport();
