export type BusEvent<T = unknown> = {
  event: string;
  payload: T;
  envelope?: unknown;
};

export type BusHandler<T = unknown> = (message: BusEvent<T>) => void;

export class EventBus {
  private readonly listeners = new Map<string, Set<BusHandler>>();

  on<T = unknown>(event: string, handler: BusHandler<T>): () => void {
    const set = this.listeners.get(event) ?? new Set<BusHandler>();
    set.add(handler as BusHandler);
    this.listeners.set(event, set);
    return () => this.off(event, handler);
  }

  once<T = unknown>(event: string, handler: BusHandler<T>): () => void {
    const wrap: BusHandler<T> = (message) => {
      this.off(event, wrap);
      handler(message);
    };
    return this.on(event, wrap);
  }

  off<T = unknown>(event: string, handler: BusHandler<T>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler as BusHandler);
    if (set.size === 0) this.listeners.delete(event);
  }

  emit<T = unknown>(event: string, payload: T, envelope?: unknown): void {
    const message: BusEvent<T> = envelope === undefined ? { event, payload } : { event, payload, envelope };
    this.dispatch(event, message);
    if (event !== "*") this.dispatch("*", message);
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  private dispatch(event: string, message: BusEvent): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(message);
      } catch {
        // One game module must not break the shared bus.
      }
    }
  }
}
