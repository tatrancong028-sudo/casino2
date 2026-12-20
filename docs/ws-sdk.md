# CORE-T24 — SDK WebSocket Client dùng chung

Chín game trên frontend dùng một SDK: `@casino/ws-sdk`. Xu ảo. SDK không gửi lệnh thanh toán tiền thật.

SDK dùng envelope CORE-T22 `{ event, payload, seq_id, server_time }` và mã lỗi trong `WS_ERROR_CODES`. Heartbeat `ping` / `pong` giữ tương thích CORE-T20. Hydrate state bàn và time-offset thuộc CORE-T23.

## 1. Hàng đợi gói tin

`send(event, payload)` tạo envelope, tăng `seq_id` từ `1`, rồi đưa vào hàng đợi gửi.

- Socket chưa mở: gói nằm trong hàng đợi, đúng thứ tự.
- Socket mở: SDK gửi lần lượt và bỏ gói đã ghi lên socket.
- Gói vào cũng được xử lý tuần tự rồi mới đưa lên event bus.

`pendingCount` là số gói còn chờ gửi.

## 2. Auto-retry

Mất kết nối ngoài ý muốn thì SDK kết nối lại với backoff, rồi gửi lại các gói còn trong hàng đợi.

- Mặc định tối đa 8 lần, `retryBaseMs=250`, `retryMaxMs=4000`.
- `disconnect()` dừng retry.
- Đóng `4001` (session bị thu hồi) không retry. SDK phát `error` với mã `SESSION_REVOKED`.
- Token đi query `?token=` vì trình duyệt không gắn header tùy ý khi mở WebSocket.

## 3. Event bus nội bộ

Module game đăng ký trên cùng một bus:

```ts
import { createWsClient, WS_EVENTS } from "@casino/ws-sdk";

const sdk = createWsClient({ url: "ws://localhost:3001/", token });
sdk.on(WS_EVENTS.JOINED, (message) => {
  // Tài Xỉu
});
sdk.on(WS_EVENTS.MESSAGE, (message) => {
  // Baccarat, cùng sự kiện, listener riêng
});
sdk.emit("table:ready", { game: "bau-cua" });
await sdk.connect();
sdk.join("tai-xiu-1");
```

- `on` / `once` / `off` / `emit` cho sự kiện server và sự kiện nội bộ giữa module.
- `*` nhận mọi sự kiện bus.
- Một listener lỗi không làm hỏng listener khác.
- Frame sai envelope phát `error` với mã dùng chung (`MISSING_FIELD`, `INVALID_JSON`, …).

Sự kiện vòng đời: `connecting`, `open`, `reconnecting`, `close`, `queued`, `sent`, `heartbeat`.

## 4. Heartbeat

- Client gửi JSON `{ "type": "ping" }`. Gateway trả `{ "type": "pong", "serverTime" }`.
- Gateway gửi `{ "type": "ping" }` thì SDK trả `{ "type": "pong" }`.
- Ping/pong không đi envelope và không phát như sự kiện game. Bus phát `heartbeat`.
- Trình duyệt tự trả lời ping frame WebSocket của gateway.

Mặc định SDK gửi ping mỗi 3000 ms. `heartbeatIntervalMs: 0` tắt vòng ping trong test.

## 5. Import trình duyệt

`@casino/shared` kéo `pg`. SDK chỉ import `@casino/shared/protocol` và `@casino/shared/games`.

## 6. Việc task này chưa làm

- Hydrate state bàn và đồng bộ đồng hồ: CORE-T23
- Component bàn game: CORE-T32
- Sảnh frontend CORE-T35 dùng SDK này để đọc `connected.lobby` và `lobby.stats`.
