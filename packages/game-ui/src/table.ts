import { formatXu } from "./format.js";
import type { SpotBets } from "./bet.js";

export type TableSpot = {
  id: string;
  label: string;
};

export type GameTableOptions = {
  title: string;
  spots: readonly TableSpot[];
  onSpot?: (spotId: string) => void;
};

export type GameTableHandle = {
  readonly element: HTMLElement;
  readonly timerHost: HTMLElement;
  render(state: { balance: number; bets: SpotBets; locked: boolean }): void;
  destroy(): void;
};

export function mountGameTable(host: HTMLElement, options: GameTableOptions): GameTableHandle {
  const root = document.createElement("section");
  root.className = "gui-table";
  root.innerHTML = `
    <header class="gui-table__header">
      <div>
        <p class="gui-table__kicker">Bàn chơi · xu ảo</p>
        <h2 class="gui-table__title"></h2>
      </div>
      <div class="gui-table__meta">
        <p class="gui-table__balance"></p>
        <div class="gui-table__timer"></div>
      </div>
    </header>
    <div class="gui-table__felt"></div>
  `;
  const title = root.querySelector(".gui-table__title") as HTMLElement;
  const balance = root.querySelector(".gui-table__balance") as HTMLElement;
  const timerHost = root.querySelector(".gui-table__timer") as HTMLElement;
  const felt = root.querySelector(".gui-table__felt") as HTMLElement;
  title.textContent = options.title;

  const spots = new Map<string, { button: HTMLButtonElement; amount: HTMLElement }>();
  for (const spot of options.spots) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gui-spot";
    button.dataset.spot = spot.id;
    button.innerHTML = `<span class="gui-spot__label"></span><strong class="gui-spot__amount"></strong>`;
    (button.querySelector(".gui-spot__label") as HTMLElement).textContent = spot.label;
    button.addEventListener("click", () => options.onSpot?.(spot.id));
    felt.append(button);
    spots.set(spot.id, {
      button,
      amount: button.querySelector(".gui-spot__amount") as HTMLElement
    });
  }

  host.replaceChildren(root);

  return {
    element: root,
    timerHost,
    render(state) {
      balance.textContent = formatXu(state.balance);
      root.classList.toggle("is-locked", state.locked);
      for (const [id, view] of spots) {
        const amount = state.bets[id] ?? 0;
        view.amount.textContent = formatXu(amount);
        view.button.disabled = state.locked;
        view.button.setAttribute("aria-label", `${view.button.querySelector(".gui-spot__label")?.textContent ?? id}, ${formatXu(amount)}`);
      }
    },
    destroy() {
      root.remove();
    }
  };
}
