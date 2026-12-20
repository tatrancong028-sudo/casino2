import {
  BetBoard,
  Countdown,
  SfxPlayer,
  bindCountdownToSdk,
  formatXu,
  mountAudioToggle,
  mountBetActions,
  mountChipTray,
  mountCountdown,
  mountGameTable,
  mountToastHost
} from "../../packages/game-ui/dist/index.js";

function createDemoSdk() {
  const listeners = new Map();
  const sdk = {
    serverTime: Date.now(),
    on(event, handler) {
      const set = listeners.get(event) ?? new Set();
      set.add(handler);
      listeners.set(event, set);
      return () => set.delete(handler);
    },
    emit(event, payload) {
      sdk.serverTime = Date.now();
      const message = {
        event,
        payload,
        envelope: { event, payload, seq_id: 1, server_time: sdk.serverTime }
      };
      for (const handler of listeners.get(event) ?? []) handler(message);
      if (event !== "*") {
        for (const handler of listeners.get("*") ?? []) handler(message);
      }
    }
  };
  return sdk;
}

const sdk = createDemoSdk();
const board = new BetBoard({ balance: 5000, spots: ["a", "b"] });
const sfx = new SfxPlayer();
const toast = mountToastHost(document.querySelector("#toast-host"));
const chips = mountChipTray(document.querySelector("#chip-host"), {
  onSelect() {
    void sfx.unlock();
    sfx.play("chip");
  }
});
const table = mountGameTable(document.querySelector("#table-host"), {
  title: "Bàn mẫu dùng chung",
  spots: [
    { id: "a", label: "Cửa A" },
    { id: "b", label: "Cửa B" }
  ],
  onSpot(spotId) {
    void sfx.unlock();
    const result = board.place(spotId, chips.chips.selected);
    if (!result.ok) {
      sfx.play("lose");
      toast.show(result.reason === "insufficient" ? "Không đủ xu" : "Không đặt được chip", "error");
      sfx.play("toast");
      return;
    }
    sfx.play("chip");
    paint();
  }
});
const timerView = mountCountdown(table.timerHost, "Cược");
let lastTickSec = -1;
const countdown = new Countdown({
  urgentMs: 5000,
  onTick(snapshot) {
    timerView.render(snapshot);
    if (snapshot.urgent && snapshot.remainingSec > 0 && snapshot.remainingSec !== lastTickSec) {
      lastTickSec = snapshot.remainingSec;
      sfx.play("tick");
    }
    if (!snapshot.urgent) lastTickSec = -1;
  },
  onExpire() {
    board.lock();
    sfx.play("lock");
    toast.show("Hết giờ cược", "info");
    sfx.play("toast");
    paint();
    window.setTimeout(() => {
      if (board.lastTotal > 0) board.settle(board.lastTotal);
      else board.unlock();
      startRound();
    }, 1200);
  }
});
bindCountdownToSdk(countdown, sdk);

const actions = mountBetActions(document.querySelector("#actions-host"), {
  onClear() {
    const result = board.clear();
    if (!result.ok) return;
    paint();
  },
  onRebet() {
    const result = board.rebet();
    if (!result.ok) {
      toast.show(result.reason === "empty" ? "Chưa có ván trước để Rebet" : "Không Rebet được", "error");
      sfx.play("toast");
      return;
    }
    sfx.play("rebet");
    toast.show(`Rebet ${formatXu(result.total)}`, "success");
    paint();
  },
  onDouble() {
    const result = board.double();
    if (!result.ok) {
      toast.show(result.reason === "empty" ? "Chưa có cược để x2" : "Không đủ xu để x2", "error");
      sfx.play("toast");
      return;
    }
    sfx.play("double");
    toast.show(`x2 thành ${formatXu(result.total)}`, "success");
    paint();
  },
  onConfirm() {
    const result = board.commit();
    if (!result.ok) {
      toast.show("Chọn chip rồi đặt vào cửa", "error");
      sfx.play("toast");
      return;
    }
    sfx.play("lock");
    toast.show(`Đã khóa ${formatXu(result.total)}`, "success");
    paint();
  }
});

mountAudioToggle(document.querySelector("#audio-host"), sfx, (muted) => {
  toast.show(muted ? "Đã tắt SFX" : "Đã bật SFX", "info");
});

function paint() {
  table.render({
    balance: board.balance,
    bets: board.isLocked ? board.lastBets : board.currentBets,
    locked: board.isLocked
  });
  actions.render({
    canRebet: board.lastTotal > 0,
    canDouble: board.currentTotal > 0,
    canConfirm: board.currentTotal > 0,
    locked: board.isLocked
  });
}

function startRound() {
  board.unlock();
  sdk.emit("round_state", { remaining_ms: 15000, phase: "betting" });
  toast.show("Ván mới, đồng hồ SDK 15 giây", "info");
  paint();
}

paint();
startRound();
