# CORE-T20 — WebSocket Gateway, JWT và heartbeat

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
npm run start:ws
```

Health: `GET /health` trên cổng `WS_PORT` (mặc định `3001`).

## 5. Việc task này chưa làm

- Redis Pub/Sub nhiều node: CORE-T21
- Envelope protocol: CORE-T22
- Reconnect và SDK client: CORE-T23, CORE-T24
