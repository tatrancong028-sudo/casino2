export type BetActionsHandle = {
  readonly element: HTMLElement;
  render(state: { canRebet: boolean; canDouble: boolean; canConfirm: boolean; locked: boolean }): void;
  destroy(): void;
};

export type BetActionsOptions = {
  onRebet?: () => void;
  onDouble?: () => void;
  onConfirm?: () => void;
  onClear?: () => void;
};

export function mountBetActions(host: HTMLElement, options: BetActionsOptions = {}): BetActionsHandle {
  const root = document.createElement("div");
  root.className = "gui-actions";
  root.innerHTML = `
    <button type="button" class="gui-btn gui-btn--ghost" data-action="clear">Xóa</button>
    <button type="button" class="gui-btn gui-btn--ghost" data-action="rebet">Rebet</button>
    <button type="button" class="gui-btn gui-btn--ghost" data-action="double">x2</button>
    <button type="button" class="gui-btn gui-btn--primary" data-action="confirm">Đặt cược</button>
  `;
  const rebet = root.querySelector('[data-action="rebet"]') as HTMLButtonElement;
  const doubled = root.querySelector('[data-action="double"]') as HTMLButtonElement;
  const confirm = root.querySelector('[data-action="confirm"]') as HTMLButtonElement;
  const clear = root.querySelector('[data-action="clear"]') as HTMLButtonElement;

  rebet.addEventListener("click", () => options.onRebet?.());
  doubled.addEventListener("click", () => options.onDouble?.());
  confirm.addEventListener("click", () => options.onConfirm?.());
  clear.addEventListener("click", () => options.onClear?.());
  host.replaceChildren(root);

  return {
    element: root,
    render(state) {
      rebet.disabled = state.locked || !state.canRebet;
      doubled.disabled = state.locked || !state.canDouble;
      confirm.disabled = state.locked || !state.canConfirm;
      clear.disabled = state.locked;
    },
    destroy() {
      root.remove();
    }
  };
}
