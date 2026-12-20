const MIN_BET = 10;
const STAKE_STEP = 10;
const MAX_DOOR = 50000;
const MAX_HAND = 150000;
const START_WALLET = 12500;
const SAMPLE_DICE = ["CUA", "GA", "CUA"];
const SAMPLE_MULT = 2;
const FACES = ["BAU", "CUA", "TOM", "CA", "GA", "NAI"];
const FACE_NAME = {
  BAU: "Bầu",
  CUA: "Cua",
  TOM: "Tôm",
  CA: "Cá",
  GA: "Gà",
  NAI: "Nai",
};
const FACE_FILE = {
  BAU: "bau",
  CUA: "cua",
  TOM: "tom",
  CA: "ca",
  GA: "ga",
  NAI: "nai",
};
const ASSET = "../../../design/assets/bau-cua/";

let chip = 10;
let wallet = START_WALLET;
let bets = emptyBets();
let lastBets = emptyBets();
let phase = "BETTING";
let timer = 30;
let timerId = null;
let plateOpen = false;
let settled = false;
let dice = ["BAU", "BAU", "BAU"];
let multiplier = 1;
let shakeTimer = null;

const toast = document.getElementById("toast");
const plateWrap = document.getElementById("plate-wrap");
const winLayer = document.getElementById("win-layer");

function emptyBets() {
  return Object.fromEntries(FACES.map((face) => [face, 0]));
}

function setToast(msg) {
  toast.textContent = msg;
}

function renderWallet() {
  document.getElementById("wallet").textContent = formatXu(wallet);
}

function currentStake() {
  return FACES.reduce((sum, face) => sum + bets[face], 0);
}

function countFace(face) {
  return dice.filter((item) => item === face).length;
}

function renderDice(showFaces) {
  $$(".die").forEach((el, i) => {
    const faceImg = el.querySelector("[data-face]");
    const face = dice[i];
    if (showFaces) {
      faceImg.hidden = false;
      faceImg.src = `${ASSET}${FACE_FILE[face]}.svg`;
      faceImg.alt = FACE_NAME[face];
      el.setAttribute("aria-label", `Xúc xắc ${i + 1}: ${FACE_NAME[face]}`);
    } else {
      faceImg.hidden = true;
      faceImg.removeAttribute("src");
      faceImg.alt = "";
      el.setAttribute("aria-label", `Xúc xắc ${i + 1} đang úp`);
    }
  });
}

function renderBets() {
  $$(".spot").forEach((spot) => {
    const key = spot.dataset.spot;
    const count = plateOpen ? countFace(key) : 0;
    spot.querySelector("[data-amt]").textContent = bets[key].toLocaleString("vi-VN");
    spot.classList.toggle("is-on", bets[key] > 0);
    spot.classList.toggle("is-win", plateOpen && count > 0);
    const hit = spot.querySelector("[data-hit]");
    if (plateOpen && count > 0) {
      hit.hidden = false;
      hit.textContent = `x${count}`;
    } else {
      hit.hidden = true;
      hit.textContent = "";
    }
    spot.disabled = phase !== "BETTING";
  });
}

function setPhase(next, seconds) {
  phase = next;
  timer = seconds;
  const labels = {
    SHAKING: "Lắc đĩa",
    BETTING: "Đặt cược",
    LOCKING: "Khóa bàn",
    REVEALING: "Mở kết quả",
  };
  document.getElementById("phase-label").textContent = labels[next];
  document.getElementById("timer").textContent = `${timer}s`;
  renderBets();
}

function closePlate() {
  plateOpen = false;
  settled = false;
  plateWrap.classList.remove("is-open");
  document.getElementById("result-label").textContent = "Chờ mở đĩa";
  document.getElementById("plate-hint").textContent = "Đĩa úp 3 xúc xắc. Bấm Lắc đĩa rồi Mở đĩa.";
  const mult = document.getElementById("mult-label");
  mult.hidden = true;
  mult.textContent = "";
  renderDice(false);
  renderBets();
}

function hideWin() {
  winLayer.hidden = true;
}

function showWin(amount) {
  document.getElementById("win-amount").textContent = formatXu(amount);
  winLayer.hidden = false;
}

function settleSample() {
  let credit = 0;
  FACES.forEach((face) => {
    const stake = bets[face];
    const count = countFace(face);
    if (!stake) return;
    if (count >= 1) {
      const profit = stake * count * multiplier;
      credit += stake + profit;
    }
  });
  if (credit > 0) {
    wallet += credit;
    renderWallet();
    if (credit >= 400) showWin(credit);
  }
  lastBets = { ...bets };
}

function openPlate(sample) {
  if (sample) {
    dice = SAMPLE_DICE.slice();
    multiplier = SAMPLE_MULT;
  }
  plateOpen = true;
  plateWrap.classList.add("is-open");
  plateWrap.classList.remove("is-shaking");
  renderDice(true);
  const names = dice.map((face) => FACE_NAME[face]).join(" · ");
  document.getElementById("result-label").textContent = names;
  document.getElementById("plate-hint").textContent = "Đĩa đã mở. Ba mặt linh vật hiện trên bàn.";
  const mult = document.getElementById("mult-label");
  if (multiplier > 1) {
    mult.hidden = false;
    mult.textContent = `Nhân thưởng phiên này: x${multiplier} trên lãi cửa thắng`;
  } else {
    mult.hidden = true;
    mult.textContent = "";
  }
  setPhase("REVEALING", 10);
  if (!settled) {
    settleSample();
    settled = true;
  }
  renderBets();
}

function shakePlate() {
  hideWin();
  closePlate();
  dice = [0, 1, 2].map(() => FACES[Math.floor(Math.random() * FACES.length)]);
  multiplier = 1;
  setPhase("SHAKING", 2);
  plateWrap.classList.add("is-shaking");
  window.clearTimeout(shakeTimer);
  shakeTimer = window.setTimeout(() => {
    plateWrap.classList.remove("is-shaking");
    if (phase === "SHAKING") setPhase("BETTING", 30);
  }, 900);
  setToast("Đĩa đang lắc. Ba xúc xắc linh vật úp đến khi mở.");
}

function placeBet(face) {
  if (phase !== "BETTING") {
    setToast("Ngoài pha đặt cược. Không nhận thêm xu.");
    return;
  }
  if (chip < MIN_BET || chip % STAKE_STEP !== 0) {
    setToast("Mức cược phải từ 10 xu và là bội của 10.");
    return;
  }
  if (bets[face] + chip > MAX_DOOR) {
    setToast("Vượt hạn mức 50.000 xu mỗi cửa.");
    return;
  }
  if (currentStake() + chip > MAX_HAND) {
    setToast("Vượt hạn mức 150.000 xu mỗi phiên.");
    return;
  }
  if (chip > wallet) {
    setToast("Không đủ xu ảo.");
    return;
  }
  bets[face] += chip;
  wallet -= chip;
  renderBets();
  renderWallet();
  setToast(`Đặt ${formatXu(chip)} vào ${FACE_NAME[face]}.`);
}

function startNextRound() {
  bets = emptyBets();
  wallet = START_WALLET;
  hideWin();
  renderWallet();
  closePlate();
  shakePlate();
  const nextRound = Number(document.getElementById("round-no").textContent) + 1;
  document.getElementById("round-no").textContent = String(nextRound);
}

function tick() {
  timer -= 1;
  if (timer > 0) {
    document.getElementById("timer").textContent = `${timer}s`;
    return;
  }
  if (phase === "SHAKING") {
    setPhase("BETTING", 30);
    return;
  }
  if (phase === "BETTING") {
    setPhase("LOCKING", 3);
    setToast("Hết 30s. Khóa bàn, không nhận cược mới.");
    return;
  }
  if (phase === "LOCKING") {
    openPlate(true);
    setToast("Mở đĩa mẫu: Cua · Gà · Cua, hệ số x2.");
    return;
  }
  startNextRound();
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
  wallet += currentStake();
  bets = emptyBets();
  renderBets();
  renderWallet();
  setToast("Đã xóa cược trên bàn.");
});

document.getElementById("btn-rebet").addEventListener("click", () => {
  if (phase !== "BETTING") {
    setToast("Rebet chỉ dùng trong pha đặt cược.");
    return;
  }
  const total = FACES.reduce((sum, face) => sum + lastBets[face], 0);
  if (!total) {
    setToast("Chưa có cược phiên trước để Rebet.");
    return;
  }
  if (total > wallet) {
    setToast("Không đủ xu để Rebet.");
    return;
  }
  bets = { ...lastBets };
  wallet -= total;
  renderBets();
  renderWallet();
  setToast(`Rebet ${formatXu(total)} theo phiên trước.`);
});

document.getElementById("btn-confirm").addEventListener("click", () => {
  if (!currentStake()) {
    setToast("Chọn ít nhất một linh vật trước khi xác nhận.");
    return;
  }
  lastBets = { ...bets };
  setToast(`Prototype ghi nhận ${formatXu(currentStake())}. Không gọi backend.`);
});

document.getElementById("btn-shake").addEventListener("click", shakePlate);
document.getElementById("btn-open").addEventListener("click", () => {
  if (!plateOpen) openPlate(true);
  setToast("Mở đĩa mẫu: Cua · Gà · Cua, hệ số x2.");
});

document.getElementById("plate").addEventListener("click", () => {
  if (phase === "REVEALING" || phase === "LOCKING") {
    if (!plateOpen) openPlate(true);
  } else {
    shakePlate();
  }
});

winLayer.addEventListener("click", hideWin);

document.addEventListener("viewportchange", () => {
  document.querySelector(".baucua").classList.toggle("is-mobile", isMobileView());
});

renderDice(false);
renderBets();
renderWallet();
closePlate();
setPhase("BETTING", 30);
timerId = setInterval(tick, 1000);
document.querySelector(".baucua").classList.toggle("is-mobile", isMobileView());
void timerId;
