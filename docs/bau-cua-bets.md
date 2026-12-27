# BCU-T04 — Đặt cược Bầu Cua nhiều linh vật, Rebet & hạn mức cửa

Xu ảo, số nguyên. Không có tiền thật. Tái sử dụng FSM phiên BCU-T03.

Luật: [`docs/games/bau-cua.md`](games/bau-cua.md). FSM: [`docs/bau-cua-fsm.md`](bau-cua-fsm.md). Sổ cái: [`docs/ledger-spec.md`](ledger-spec.md). WS: [`docs/ws-gateway.md`](ws-gateway.md).

## 1. Đặt nhiều ô trong một lệnh

Người chơi gửi một hoặc nhiều cửa linh vật trong cùng request. Cửa trùng cộng dồn. Tổng xu của lệnh được `LOCK` một lần trên Ledger hiện có. Lệnh thất bại thì không cửa nào được ghi và số dư không đổi.

Chỉ nhận lệnh khi FSM đang `BETTING`.

Mặt cửa: `0..5` hoặc `BAU`, `CUA`, `TOM`, `CA`, `GA`, `NAI`.

## 2. Hạn mức

Mặc định BCU-T01, cấu hình được trên bàn:

| Tham số | Mặc định |
|---|---:|
| `minBet` | 10 |
| `stakeStep` | 10 |
| `userMaxPerDoor` | 50.000 |
| `userMaxPerHand` | 150.000 |

Cược làm tổng một cửa vượt `userMaxPerDoor` bị từ chối cả lệnh.

## 3. Rebet

Rebet chép đúng 6 cửa của vòng liền trước. Mỗi cửa kiểm tra lại hạn mức và số dư. Rebet chỉ chạy khi user chưa đặt vòng hiện tại.

## 4. Snapshot công khai

Client nhận `publicBoard()` / `publicSnapshot()`. Trong `BETTING` và `LOCKING`, `outcome` là `null`. Không gửi và không `JSON.stringify` instance FSM. Field `#outcome` giữ 3 xúc xắc và `M` đến `REVEALING`.

## 5. API

`api-gateway` và `ws-gateway` dùng chung trạng thái bàn trên Redis (`bau-cua:table:{tableId}`). Process mặc định tự mở bàn khi client đọc board hoặc đặt cược, và gắn Redis publisher cho tổng 6 ô. Hai process không chia sẻ registry trong bộ nhớ.

Mọi route cần `Authorization: Bearer <accessToken>`.

| Method | Path | Việc |
|---|---|---|
| GET | `/games/bau-cua/tables/:tableId` | Board công khai và tổng 6 ô |
| POST | `/games/bau-cua/tables/:tableId/bets` | Đặt nhiều cửa. Body: `idempotencyKey`, `spots` |
| POST | `/games/bau-cua/tables/:tableId/rebet` | Rebet vòng trước. Body: `idempotencyKey` |

## 6. WebSocket

Gateway nhận:

- `{ "type": "bau-cua.board", "tableId": "..." }`
- `{ "type": "bau-cua.bet", "tableId": "...", "idempotencyKey": "...", "spots": [...] }`
- `{ "type": "bau-cua.rebet", "tableId": "...", "idempotencyKey": "..." }`

Sau lệnh thành công, worker publish Redis `ws:table:{tableId}`:

```json
{
  "target": "room",
  "roomId": "<tableId>",
  "payload": {
    "type": "bau-cua.spots",
    "game": "bau-cua",
    "spots": [0, 0, 0, 0, 0, 0]
  }
}
```

WS Gateway fan-out tin này tới thành viên bàn. Payload chỉ có tổng xu 6 ô và pha công khai.

## 7. Việc task này chưa làm

- Trả thưởng x1/x2/x3, áp `M`, phí sàn: BCU-T05
- Đồng hồ 45s từng pha
