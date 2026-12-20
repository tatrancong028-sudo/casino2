export type ToastTone = "info" | "success" | "error";

export type ToastItem = {
  id: number;
  message: string;
  tone: ToastTone;
};

export type ToastHostOptions = {
  durationMs?: number;
  now?: () => number;
};

export class ToastQueue {
  private nextId = 1;
  private items: ToastItem[] = [];

  push(message: string, tone: ToastTone = "info"): ToastItem {
    const item = { id: this.nextId, message, tone };
    this.nextId += 1;
    this.items.push(item);
    return item;
  }

  dismiss(id: number): void {
    this.items = this.items.filter((item) => item.id !== id);
  }

  list(): ToastItem[] {
    return [...this.items];
  }
}

export type ToastViewHandle = {
  readonly element: HTMLElement;
  show(message: string, tone?: ToastTone): ToastItem;
  destroy(): void;
};

export function mountToastHost(host: HTMLElement, options: ToastHostOptions = {}): ToastViewHandle {
  const queue = new ToastQueue();
  const durationMs = options.durationMs ?? 2400;
  const root = document.createElement("div");
  root.className = "gui-toast-host";
  root.setAttribute("aria-live", "polite");
  host.replaceChildren(root);

  const paint = (): void => {
    root.replaceChildren(
      ...queue.list().map((item) => {
        const node = document.createElement("div");
        node.className = `gui-toast gui-toast--${item.tone}`;
        node.dataset.id = String(item.id);
        node.textContent = item.message;
        return node;
      })
    );
  };

  return {
    element: root,
    show(message: string, tone: ToastTone = "info") {
      for (const existing of queue.list()) queue.dismiss(existing.id);
      const item = queue.push(message, tone);
      paint();
      setTimeout(() => {
        queue.dismiss(item.id);
        paint();
      }, durationMs);
      return item;
    },
    destroy() {
      root.remove();
    }
  };
}
