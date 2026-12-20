import { formatXu } from "./format.js";

export const DEFAULT_CHIP_VALUES = [10, 50, 100, 500, 1000] as const;

export type ChipValue = (typeof DEFAULT_CHIP_VALUES)[number] | number;

export type ChipSetOptions = {
  values?: readonly number[];
  selected?: number;
};

export class ChipSet {
  readonly values: readonly number[];
  private selectedValue: number;

  constructor(options: ChipSetOptions = {}) {
    const values = (options.values ?? DEFAULT_CHIP_VALUES).map((value) => Math.trunc(value));
    if (values.length === 0) throw new Error("Chip set needs at least one denomination");
    if (values.some((value) => value <= 0)) throw new Error("Chip values must be positive xu amounts");
    this.values = values;
    this.selectedValue = options.selected && values.includes(options.selected) ? options.selected : values[0]!;
  }

  get selected(): number {
    return this.selectedValue;
  }

  select(value: number): number {
    if (!this.values.includes(value)) {
      throw new Error(`Chip ${value} is not in this set`);
    }
    this.selectedValue = value;
    return this.selectedValue;
  }
}

export type ChipTrayHandle = {
  readonly element: HTMLElement;
  readonly chips: ChipSet;
  select(value: number): void;
  destroy(): void;
};

export function mountChipTray(
  host: HTMLElement,
  options: ChipSetOptions & { onSelect?: (value: number) => void } = {}
): ChipTrayHandle {
  const chips = new ChipSet(options);
  const root = document.createElement("div");
  root.className = "gui-chip-tray";
  root.setAttribute("role", "radiogroup");
  root.setAttribute("aria-label", "Bộ chip cược xu");

  const buttons = new Map<number, HTMLButtonElement>();

  function paint(): void {
    for (const [value, button] of buttons) {
      const active = value === chips.selected;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-checked", active ? "true" : "false");
    }
  }

  for (const value of chips.values) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `gui-chip gui-chip--${chipTone(value)}`;
    button.dataset.value = String(value);
    button.setAttribute("role", "radio");
    button.setAttribute("aria-label", `Chip ${formatXu(value)}`);
    button.innerHTML = `<span class="gui-chip__value">${value.toLocaleString("vi-VN")}</span><span class="gui-chip__unit">xu</span>`;
    button.addEventListener("click", () => {
      chips.select(value);
      paint();
      options.onSelect?.(value);
    });
    buttons.set(value, button);
    root.append(button);
  }

  paint();
  host.replaceChildren(root);

  return {
    element: root,
    chips,
    select(value: number) {
      chips.select(value);
      paint();
    },
    destroy() {
      root.remove();
    }
  };
}

function chipTone(value: number): string {
  if (value >= 1000) return "gold";
  if (value >= 500) return "red";
  if (value >= 100) return "blue";
  if (value >= 50) return "green";
  return "ivory";
}
