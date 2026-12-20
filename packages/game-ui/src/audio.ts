export const SFX_IDS = ["chip", "tick", "lock", "win", "lose", "toast", "rebet", "double"] as const;
export type SfxId = (typeof SFX_IDS)[number];

type Tone = { frequency: number; durationMs: number; type: OscillatorType; gain: number };

const TONES: Record<SfxId, Tone> = {
  chip: { frequency: 880, durationMs: 70, type: "triangle", gain: 0.05 },
  tick: { frequency: 640, durationMs: 50, type: "square", gain: 0.03 },
  lock: { frequency: 220, durationMs: 160, type: "sawtooth", gain: 0.04 },
  win: { frequency: 523, durationMs: 240, type: "triangle", gain: 0.06 },
  lose: { frequency: 196, durationMs: 220, type: "sine", gain: 0.05 },
  toast: { frequency: 740, durationMs: 90, type: "sine", gain: 0.04 },
  rebet: { frequency: 494, durationMs: 110, type: "triangle", gain: 0.05 },
  double: { frequency: 659, durationMs: 130, type: "triangle", gain: 0.05 }
};

export type SfxPlayerOptions = {
  muted?: boolean;
  createContext?: () => AudioContext | undefined;
};

export class SfxPlayer {
  private mutedState: boolean;
  private context: AudioContext | undefined;
  private readonly createContext: () => AudioContext | undefined;
  readonly played: SfxId[] = [];

  constructor(options: SfxPlayerOptions = {}) {
    this.mutedState = options.muted ?? false;
    this.createContext =
      options.createContext ??
      (() => {
        const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        return Ctor ? new Ctor() : undefined;
      });
  }

  get muted(): boolean {
    return this.mutedState;
  }

  mute(): void {
    this.mutedState = true;
  }

  unmute(): void {
    this.mutedState = false;
  }

  toggle(): boolean {
    this.mutedState = !this.mutedState;
    return this.mutedState;
  }

  async unlock(): Promise<void> {
    const context = this.ensureContext();
    if (context && context.state === "suspended") await context.resume();
  }

  play(id: SfxId): boolean {
    this.played.push(id);
    if (this.mutedState) return false;
    const context = this.ensureContext();
    if (!context) return false;
    const tone = TONES[id];
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = tone.type;
    oscillator.frequency.value = tone.frequency;
    gain.gain.value = tone.gain;
    oscillator.connect(gain);
    gain.connect(context.destination);
    const now = context.currentTime;
    oscillator.start(now);
    oscillator.stop(now + tone.durationMs / 1000);
    return true;
  }

  private ensureContext(): AudioContext | undefined {
    if (!this.context) this.context = this.createContext();
    return this.context;
  }
}

export type AudioToggleHandle = {
  readonly element: HTMLButtonElement;
  render(): void;
  destroy(): void;
};

export function mountAudioToggle(host: HTMLElement, player: SfxPlayer, onChange?: (muted: boolean) => void): AudioToggleHandle {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "gui-audio-toggle";
  host.replaceChildren(button);

  const render = (): void => {
    button.textContent = player.muted ? "Bật SFX" : "Tắt SFX";
    button.setAttribute("aria-pressed", player.muted ? "true" : "false");
    button.setAttribute("aria-label", player.muted ? "Bật âm thanh hiệu ứng" : "Tắt âm thanh hiệu ứng");
  };

  button.addEventListener("click", () => {
    void player.unlock();
    player.toggle();
    render();
    onChange?.(player.muted);
  });

  render();
  return {
    element: button,
    render,
    destroy() {
      button.remove();
    }
  };
}
