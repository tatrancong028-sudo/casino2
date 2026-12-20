# CORE-T28 — Room Manager & Matchmaking PvP

Worker PvP tạo bàn, ghép bàn nhanh, chọn mức cược xu ảo, kiểm tra số dư tối thiểu, và dọn Zombie Room. Không có tiền thật.

Phụ thuộc CORE-T21: sự kiện bàn publish lên kênh Redis `ws:table:{table_id}` theo envelope fan-out hiện có (`target: "room"`).

## 1. Game và mức cược

Chỉ Poker, Tiến Lên, Ba Cây.

| Game | Ghế |
|---|---|
| Poker | 6 |
| Tiến Lên | 4 |
| Ba Cây | 8 |

Mức cược xu: `10`, `50`, `100`, `500`, `1000`. Số dư tối thiểu để ngồi bàn bằng mức cược của bàn.

## 2. API nội bộ

`createRoomManager` trong `@casino/game-workers`:

| Hàm | Việc |
|---|---|
| `listStakes(gameCode)` | Danh sách mức cược |
| `createRoom({ userId, gameCode, stakeXu })` | Tạo bàn, host ngồi ghế 0 |
| `quickJoin({ userId, gameCode, stakeXu })` | Vào bàn chờ cùng game và mức; không có thì tạo bàn mới |
| `joinRoom({ userId, roomId })` | Vào một bàn cụ thể |
| `leaveRoom` / `heartbeat` | Rời bàn / giữ bàn sống |
| `sweepZombies` | Xóa bàn trống hoặc bàn không còn hoạt động |

Một user chỉ ngồi một bàn. Quick join ưu tiên bàn đang chờ nhiều người nhất, rồi bàn tạo sớm hơn.

## 3. Kiểm tra số dư

Room Manager gọi `getWallet` của Ledger hiện có. So `available` với `minBalanceXu`. Không ghi sổ cái, không khóa xu ở task này. FSM từng game sẽ lock khi đặt cược.

Available thấp hơn mức tối thiểu: `INSUFFICIENT_BALANCE`.

## 4. Zombie Room

State bàn nằm trên Redis.

- Bàn trống sau khi người cuối rời: dọn khi quá `PVP_EMPTY_TTL_MS` (mặc định 30s).
- Bàn còn người nhưng không heartbeat / hoạt động: dọn khi quá `PVP_IDLE_TTL_MS` (mặc định 120s).

Sweep xóa key Redis, chỉ mục waiting, và ghế user, rồi publish `room.closed`.

Process game-workers (`npm run start:pvp`) tạo Room Manager lúc khởi động và gọi `sweepZombies` mỗi `PVP_SWEEP_INTERVAL_MS` (mặc định 5s). Bàn trống bị dọn sau TTL mà không cần caller bên ngoài.

## 5. Việc task này chưa làm

- FSM Tiến Lên / Ba Cây
- FSM bàn Poker: [`docs/poker-fsm.md`](poker-fsm.md)
- Bot lấp bàn (CORE-T31)
- Lock buy-in khi vào bàn
- UI sảnh chọn mức bàn (CORE-T35)
