# TX-T04 — API/WS đặt cược Tài Xỉu & cân cửa FIFO

Kế thừa [`TaiXiuSessionFsm`](tai-xiu-fsm.md). Xu ảo, số nguyên. Không có tiền thật.

Luật: [`docs/games/tai-xiu.md`](games/tai-xiu.md). Hạch toán: [`docs/ledger-spec.md`](ledger-spec.md).

## 1. Nhận cược

Lệnh cược chỉ được nhận khi FSM đang `BETTING` (`acceptsBets = true`), kể cả giây cuối còn lại 1 ms.

Khi đồng hồ sang Balance (`LOCKING`), mọi lệnh mới bị từ chối `BETTING_CLOSED`. Nếu `LOCK` đã commit sau khi bàn đóng, worker `REFUND` ngay và không đưa cược vào bàn.

Mỗi lệnh hợp lệ gọi Ledger `LOCK` tức thời: Available giảm, Locked tăng, rồi mới ghi cược lên bàn.

Hạn mức P0: `min_bet = 10`, `stake_step = 10`, `max_bet_per_user_per_hand = 100000`. Một user chỉ đặt một cửa mỗi phiên; được cộng thêm cùng cửa.

## 2. Cân cửa FIFO

Đầu pha Balance, worker cân một lần:

- `matched = min(tai_total, xiu_total)`
- Cửa nặng hoàn `excess` theo `bet_seq` tăng dần
- Lệnh vượt `matched` được giữ một phần, hoàn phần đuôi
- Journal `REFUND`: Locked về Available, không thu phí

## 3. API và WS

REST trên Game Workers (`GAME_WORKERS_PORT`, mặc định 3003), API Gateway chuyển tiếp:

| Method | Path | Việc |
|---|---|---|
| GET | `/games/tai-xiu/tables/:tableId` | Snapshot bàn công khai |
| POST | `/games/tai-xiu/tables/:tableId/bets` | Đặt cược `{ side, amount, idempotencyKey? }` |

Cả hai cần `Authorization: Bearer <accessToken>`.

WS Gateway nhận `{ "type": "tai-xiu.bet", "tableId", "side", "amount" }` và chuyển sang cùng API. Worker publish Redis `ws:table:{tableId}` payload `tai-xiu.snapshot`.

Client chỉ nhận snapshot Tài Xỉu. Không gửi instance FSM: field `private` sau compile vẫn giữ xúc xắc và seed trước reveal. `TaiXiuSessionFsm.toJSON()` trả `taiXiuSnapshot()`.

## 4. Chỗ xem code

- [`apps/game-workers/src/tai-xiu-bets.ts`](../apps/game-workers/src/tai-xiu-bets.ts)
- [`apps/game-workers/src/tai-xiu-balance.ts`](../apps/game-workers/src/tai-xiu-balance.ts)
- [`apps/game-workers/src/tai-xiu-http.ts`](../apps/game-workers/src/tai-xiu-http.ts)
- Test: [`apps/game-workers/test/tai-xiu-bets.test.ts`](../apps/game-workers/test/tai-xiu-bets.test.ts)

## 5. Việc task này chưa làm

- Batch settlement và nổ hũ: TX-T05
- Bảng cầu: TX-T06
