const suits = ["s", "h", "d", "c"];
const ranks = ["a", "2", "3", "4", "5", "6", "7", "8", "9", "10", "j", "q", "k"];

function cardImg(name, alt) {
  const img = document.createElement("img");
  img.src = `../../design/assets/cards/${name}.svg`;
  img.alt = alt;
  return img;
}

const sample = document.getElementById("sample-cards");
["as", "kh", "qd", "jc", "10h", "back"].forEach((name) => {
  sample.appendChild(cardImg(name, name));
});

const all = document.getElementById("all-cards");
suits.forEach((suit) => {
  ranks.forEach((rank) => {
    all.appendChild(cardImg(`${rank}${suit}`, `${rank}${suit}`));
  });
});
all.appendChild(cardImg("back", "Mặt sau"));

const win = document.getElementById("big-win");
document.getElementById("play-win").addEventListener("click", () => {
  win.hidden = false;
  win.classList.add("is-overlay");
  document.body.classList.add("win-open");
});
win.addEventListener("click", () => {
  win.hidden = true;
  win.classList.remove("is-overlay");
  document.body.classList.remove("win-open");
});
