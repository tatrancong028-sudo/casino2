# CORE-T22 — Giao thức WebSocket JSON và Envelope

WS Gateway và client dùng **JSON**. Protobuf không bắt buộc và chưa có trong repo. Xu ảo. Giao thức không mang lệnh thanh toán tiền thật.

Heartbeat `ping` / `pong` giữ tương thích CORE-T20. Mọi bản tin ứng dụng và mọi lần fan-out dùng envelope dưới đây.

## 1. Envelope

Mỗi bản tin ứng dụng là một object JSON:

```json
{
  "event": "join",
  "payload": { "roomId": "table-1" },
  "seq_id": 1,
  "server_time": 1734670000000
}
```

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `event` | string không rỗng | Tên sự kiện |
| `payload` | bất kỳ giá trị JSON, kể cả `null` | Nội dung sự kiện. Trường phải có mặt |
| `seq_id` | số nguyên `>= 1` | Số thứ tự. Server tăng `seq_id` trên từng kết nối, bắt đầu từ `1` |
| `server_time` | số, unix milliseconds | Đồng hồ. Server luôn gắn giờ server khi gửi. Client gửi giờ local |

Thiếu một trong bốn trường: gateway trả envelope `error` với mã `MISSING_FIELD`.

## 2. Sự kiện

Client gửi:

| `event` | `payload` |
|---|---|
| `join` | `{ "roomId": "..." }` hoặc `{ "tableId": "..." }` |
| `leave` | `{ "roomId": "..." }` hoặc `{ "tableId": "..." }` |
| `time_sync` | `{ "client_time": <unix ms> }` |
| `hydrate` | `{ "roomId": "..." }` hoặc `{ "tableId": "..." }` |

Server gửi:

| `event` | `payload` |
|---|---|
| `connected` | `{ "connectionId", "userId", "heartbeatTimeoutMs", "rooms" }` |
| `joined` | `{ "roomId" }` |
| `left` | `{ "roomId" }` |
| `message` | `{ "target", "userId?", "roomId?", "payload", "publishedAt" }` — fan-out user / bàn / server / sảnh |
| `error` | `{ "code", "message", "field?" }` |
| `time_synced` | `{ "client_time", "server_recv_time" }` |
| `hydrated` | `{ "roomId", "state", "revision", "updatedAt" }` |

Sự kiện client không nằm trong danh sách: `UNKNOWN_EVENT`. `join` / `leave` thiếu `roomId` và `tableId`: `INVALID_PAYLOAD`.

Heartbeat không dùng envelope:

- Client `{ "type": "ping" }` → server `{ "type": "pong", "serverTime": <ms> }`
- Client `{ "type": "pong" }` hoặc frame WebSocket pong giữ kết nối

## 3. Mã lỗi dùng chung

Client đọc `payload.code` trên envelope `error`. Cùng bộ mã dùng khi upgrade HTTP bị từ chối (`error` trên body JSON).

| Mã | Khi nào |
|---|---|
| `INVALID_JSON` | Frame không phải JSON |
| `INVALID_ENVELOPE` | JSON không phải object, hoặc sai kiểu `event` / `seq_id` / `server_time` |
| `MISSING_FIELD` | Thiếu `event`, `payload`, `seq_id`, hoặc `server_time` |
| `UNKNOWN_EVENT` | `event` không được gateway hỗ trợ |
| `INVALID_PAYLOAD` | Payload thiếu dữ liệu bắt buộc, ví dụ `roomId` |
| `TOKEN_REQUIRED` | Upgrade thiếu access token. HTTP 401 |
| `INVALID_TOKEN` | Access token sai. HTTP 401 |
| `SESSION_REVOKED` | Session thiếu, hết hạn, bị thu hồi, hoặc tài khoản không `active`. HTTP 401 |
| `SHUTTING_DOWN` | Gateway đang tắt, không nhận kết nối mới. HTTP 503 |

Module dùng chung: `@casino/shared` (`createEnvelope`, `parseEnvelope`, `WS_ERROR_CODES`, `WS_EVENTS`).

## 4. Ví dụ

Vào bàn:

```json
{ "event": "join", "payload": { "roomId": "tai-xiu-1" }, "seq_id": 1, "server_time": 1734670000100 }
```

Gateway xác nhận:

```json
{ "event": "joined", "payload": { "roomId": "tai-xiu-1" }, "seq_id": 2, "server_time": 1734670000112 }
```

Fan-out một user:

```json
{
  "event": "message",
  "payload": {
    "target": "user",
    "userId": "…",
    "payload": { "kind": "balance", "xu": 1000 },
    "publishedAt": 1734670000200
  },
  "seq_id": 3,
  "server_time": 1734670000201
}
```

## 5. Việc task này chưa làm

- Reconnect, hydrate state, time-offset: [`docs/ws-reconnect.md`](ws-reconnect.md) (CORE-T23)
- SDK client dùng envelope này: [`docs/ws-sdk.md`](ws-sdk.md)
