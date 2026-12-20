# CORE-T23 — Reconnect, state hydration, đồng bộ đồng hồ

Client WebSocket tự nối lại khi mất mạng, khôi phục trạng thái bàn, và tính time-offset giữa đồng hồ client với server. Bản tin dùng envelope CORE-T22 (`event`, `payload`, `seq_id`, `server_time`) và mã lỗi dùng chung. Xu ảo.

SDK hàng đợi gói tin và event bus đầy đủ thuộc CORE-T24. Module task này: [`packages/ws-client`](../packages/ws-client).

## 1. Time-offset

Client gửi envelope `time_sync`:

```json
{ "event": "time_sync", "payload": { "client_time": 1734670000000 }, "seq_id": 2, "server_time": 1734670000000 }
```

Server trả `time_synced`:

```json
{
  "event": "time_synced",
  "payload": { "client_time": 1734670000000, "server_recv_time": 1734670000040 },
  "seq_id": 3,
  "server_time": 1734670000041
}
```

Client ghi `t0` lúc gửi, `t3` lúc nhận, lấy `t1 = server_recv_time`, `t2 = envelope.server_time`, rồi tính:

- `offsetMs = ((t1 - t0) + (t2 - t3)) / 2`
- `rttMs = (t3 - t0) - (t2 - t1)`
- giờ server ước lượng: `Date.now() + offsetMs`

`client_time` thiếu hoặc không phải số: envelope `error` mã `INVALID_PAYLOAD`.

## 2. Hydrate trạng thái bàn

Redis giữ snapshot bàn (`ws:table-state:{roomId}`) và danh sách bàn của user (`ws:user-rooms:{userId}`, TTL 10 phút).

- `join` lưu membership, trả `joined`, rồi `hydrated` với `{ roomId, state, revision, updatedAt }`.
- Client đã ở bàn gửi `hydrate` để lấy lại snapshot.
- `leave` xóa membership. Mất mạng không xóa membership, nên lần nối lại vẫn thấy bàn.

`hydrated` khi chưa có snapshot: `state: null`, `revision: 0`.

Game worker ghi state bằng `gateway.setRoomState(roomId, state)`.

## 3. Reconnect

Khi socket đóng ngoài ý muốn, client:

1. Mở lại WebSocket với cùng access token.
2. Nhận `connected` kèm `rooms` đã lưu.
3. Đồng bộ lại đồng hồ.
4. `join` từng bàn và áp `hydrated`.

`close()` chủ động thì không reconnect. Hàng đợi lệnh và auto-retry gửi lại thuộc CORE-T24.

## 4. Sự kiện thêm

| `event` | Chiều | `payload` |
|---|---|---|
| `time_sync` | client → server | `{ "client_time" }` |
| `time_synced` | server → client | `{ "client_time", "server_recv_time" }` |
| `hydrate` | client → server | `{ "roomId" }` hoặc `{ "tableId" }` |
| `hydrated` | server → client | `{ "roomId", "state", "revision", "updatedAt" }` |

`connected.payload.rooms` là danh sách bàn cần khôi phục.
