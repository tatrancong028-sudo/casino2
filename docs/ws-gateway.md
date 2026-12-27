# CORE-T20 / CORE-T21 / CORE-T22 / CORE-T23 — WebSocket Gateway, JWT, heartbeat, Redis Pub/Sub, envelope, reconnect

WS Gateway mở kết nối realtime cho sảnh và game. Xu ảo. Gateway không trừ xu và không có thanh toán tiền thật.

## 1. Xác thực

Client gửi access token JWT hiện có:

- Header `Authorization: Bearer <accessToken>`
- Hoặc query `?token=` / `?access_token=` vì trình duyệt không gắn header tùy ý khi mở WebSocket

Gateway gọi Account để:

1. Xác minh chữ ký và hạn JWT.
2. Đọc `sessions`: từ chối khi thiếu session, session đã thu hồi, hết hạn, hoặc tài khoản không `active`.

Thiếu token, token sai, hoặc session bị thu hồi: HTTP `401` lúc upgrade, không mở socket.

## 2. Kết nối và heartbeat

Mỗi socket được theo dõi: `connectionId`, `userId`, `sessionId`, `lastPongAt`.

- Server gửi ping định kỳ.
- Client trả pong (frame WebSocket hoặc JSON `{ "type": "pong" }`).
- Nếu không nhận pong trong **10 giây**, gateway đóng kết nối với mã `4000`.
- Session bị thu hồi trong lúc đang mở cũng bị đóng.

Mặc định: `WS_HEARTBEAT_TIMEOUT_MS=10000`, `WS_HEARTBEAT_INTERVAL_MS=3000`.

## 3. Graceful shutdown

Khi nhận `SIGINT` / `SIGTERM`:

1. Ngừng nhận kết nối mới (`503`).
2. Gửi close `1001` (`server shutting down`) cho client đang mở.
3. Đợi đóng sạch, rồi terminate socket còn lại.

## 4. Chạy local

```bash
npm run build
JWT_SECRET=dev-only-change-me-use-32-chars-min \
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
REDIS_URL=redis://localhost:6379 \
npm run start:ws
```

Health: `GET /health` trên cổng `WS_PORT` (mặc định `3001`).

## 5. Redis Pub/Sub nhiều node (CORE-T21)

Nhiều instance WS Gateway dùng Redis Pub/Sub sẵn có. Không thêm Kafka. Xu ảo. Gateway không trừ xu.

Kênh:

| Kênh | Đích |
|---|---|
| `ws:user:{user_id}` | Một user, mọi socket của user đó trên mọi instance |
| `ws:table:{table_id}` | Một bàn / phòng. Client gửi envelope `join` với `payload.roomId` hoặc `tableId` |
| `ws:server` | Toàn server |
| `ws:lobby` | Broadcast sảnh, cùng fan-out tới mọi kết nối đang mở |

Mỗi instance subscribe Redis rồi gửi envelope JSON `{ "event": "message", "payload", "seq_id", "server_time" }` cho socket local khớp đích. Publish đi Redis trước; instance phát tin cũng nhận lại từ Redis nên không gửi trùng. Client vào bàn bằng envelope `join`.

API process: `publishUser`, `publishRoom`, `publishServer`, `publishLobby`.

Hai instance cùng Redis: tin publish từ instance nào cũng tới client trên cả hai instance.

## 6. Envelope protocol (CORE-T22)

Bản tin ứng dụng dùng envelope `{ event, payload, seq_id, server_time }`. Mã lỗi dùng chung nằm trong [`docs/ws-protocol.md`](ws-protocol.md). JSON là đủ. Heartbeat `ping` / `pong` giữ nguyên.

## 7. Reconnect, hydration, clock (CORE-T23)

Mất mạng: client `@casino/ws-client` nối lại, đọc `connected.rooms`, `join` lại bàn, nhận `hydrated`. Time-offset tính từ `time_sync` / `time_synced`. Chi tiết: [`docs/ws-reconnect.md`](ws-reconnect.md).

## 8. Việc task này chưa làm

- SDK client đầy đủ: [`docs/ws-sdk.md`](ws-sdk.md)
