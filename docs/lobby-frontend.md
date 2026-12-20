# CORE-T35 — Frontend sảnh chính (Lobby)

Sảnh responsive desktop và mobile. Xu ảo. Không có nút nạp, rút, hay thanh toán tiền thật.

Phụ thuộc: layout CORE-T34 ([`docs/ui-lobby.md`](ui-lobby.md), [`prototype/lobby/`](../prototype/lobby/)) và SDK CORE-T24 ([`docs/ws-sdk.md`](ws-sdk.md)).

## 1. Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Danh sách 9 game | Catalog [`apps/lobby/src/catalog.ts`](../apps/lobby/src/catalog.ts) |
| Số người chơi online | SDK đọc `connected.lobby` và `lobby.stats` từ WS Gateway |
| Lọc game yêu thích | Chip **Yêu thích**, lưu `localStorage` |
| Banner sự kiện | Carousel sự kiện xu ảo |
| Mức bàn cùng danh sách game và số người online | Mỗi thẻ ghi mức bàn; hộp mức bàn nhắc lại số online của game đó |
| Desktop và mobile | Breakpoint 768px; control không bị cắt ở 390px |

## 2. Chín game và mức bàn

Mức bàn trên sảnh lấy từ layout CORE-T34. Hạn mức vận hành thật do backoffice cấu hình sau.

| Game | Nhóm | Mức bàn |
|---|---|---|
| Baccarat | Game Bài | 2.000–20.000 / 10.000–100.000 / 50.000–500.000 xu |
| Poker | Game Bài | Buy-in 4.000–10.000 / 20.000–50.000 / 80.000–200.000 xu |
| Tiến Lên | Game Bài | 1.000 / 5.000 / 20.000 xu |
| Ba Cây | Game Bài | 1.000 / 5.000 / 10.000 xu |
| Tài Xỉu | Mini/Phiên | 1.000 / 5.000 / 10.000 xu |
| Xóc Đĩa | Mini/Phiên | 1.000 / 5.000 / 10.000 xu |
| Bầu Cua | Mini/Phiên | 500 / 2.000 / 5.000 xu |
| Slot | Slot | 100 / 500 / 1.000 xu mỗi vòng |
| Lô Đề | Lô Đề | 1.000 / 5.000 / 10.000 xu mỗi điểm |

Nút **Vào bàn** vẫn tắt. Vào bàn thuộc UI từng game.

## 3. Số người online

Frontend không bịa số người chơi.

1. Chưa đăng nhập: `Đăng nhập để xem số người online`.
2. Đang kết nối SDK: `Đang tải số người online…`.
3. Gateway gửi `lobby.online`: hiện đúng số user đang mở socket trên instance đó, và số user trong bàn từng game (`tai-xiu`, `tai-xiu-1`, …).
4. Gateway không gửi số liệu, mất kết nối, hoặc quá hạn chờ: `Chưa có số liệu` / thông báo trống. Không dùng số mẫu của prototype CORE-T34.

Jackpot trên prototype T34 là số giả lập. Bản T35 hiện `Chưa nhận được quỹ hũ từ sảnh` cho đến khi gateway gửi quỹ hũ.

Đếm online hiện tại là theo từng instance WS Gateway. Presence nhiều node chưa nằm trong task này.

## 4. Chạy local

```bash
npm run build
npm run start:api
npm run start:ws
npm run start:lobby
```

Mở http://localhost:4174. Lobby phục vụ UI, chuyển `/auth/*` sang API Gateway, và trình duyệt mở WS tới `WS_ORIGIN` (mặc định `ws://127.0.0.1:3001`).

## 5. Ngoài phạm vi

- Chat sảnh và marquee thắng lớn: CORE-T36 / CORE-T37
- Hydrate state bàn: CORE-T23
- Luật và UI từng bàn game
