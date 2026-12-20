# CORE-T32 — Bộ component UI game chung

Thư viện frontend `@casino/game-ui` dùng lại cho 9 game. Xu trong UI là xu ảo, không đổi thành tiền thật.

CSS: [`packages/game-ui/css/game-ui.css`](../packages/game-ui/css/game-ui.css). Token lấy từ [`design/tokens.css`](../design/tokens.css). Trang xem thử: [`prototype/game-ui/index.html`](../prototype/game-ui/index.html).

## Thành phần

| Thành phần | API | Việc |
|---|---|---|
| Bộ chip cược | `ChipSet`, `mountChipTray` | Mệnh giá 10 / 50 / 100 / 500 / 1.000 xu |
| Bàn | `mountGameTable` | Mặt bàn felt, số dư xu, các cửa đặt |
| Đồng hồ | `Countdown`, `mountCountdown`, `bindCountdownToSdk` | Đếm ngược; đọc `remaining_ms` hoặc `ends_at` từ event bus SDK |
| SFX | `SfxPlayer`, `mountAudioToggle` | Chip, tick, khóa, thắng/thua, toast, Rebet, x2 |
| Toast | `ToastQueue`, `mountToastHost` | Thông báo thành công / lỗi trên bàn |
| Rebet / x2 | `BetBoard`, `mountBetActions` | Lặp cược ván trước, nhân đôi cược hiện tại |

## Đồng hồ và SDK

`bindCountdownToSdk` lắng nghe `@casino/ws-sdk`. Mỗi envelope có `server_time` thì đồng hồ lấy mốc đó. Payload chứa một trong các field:

- `remaining_ms`, `remainingMs`, `betting_remaining_ms`
- `remaining_sec`, `remainingSec`
- `ends_at`, `deadline`, `betting_ends_at`

Hydrate state và time-offset đầy đủ vẫn thuộc CORE-T23. Component này chỉ cần SDK đã có `serverTime` và event bus.

```ts
import { createWsClient } from "@casino/ws-sdk";
import { Countdown, bindCountdownToSdk } from "@casino/game-ui";

const sdk = createWsClient({ url, token });
const countdown = new Countdown();
bindCountdownToSdk(countdown, sdk);
await sdk.connect();
```

## Rebet và x2

- **Rebet** đặt lại đúng các cửa và mức xu của ván vừa khóa.
- **x2** nhân đôi tổng cược hiện tại trên từng cửa.
- Cả hai bị từ chối khi bàn khóa hoặc số dư xu không đủ.

## Xem thử

```bash
npm run build
python3 -m http.server 8080
```

Mở http://localhost:8080/prototype/game-ui/
