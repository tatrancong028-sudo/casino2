# CORE-T49 — Giao diện Backoffice cấu hình 9 game

Xu ảo. Hạn mức, tỷ lệ thưởng và phí tính bằng xu. Không có tiền thật, không có nạp/rút.

UI nằm trên process **backoffice**, cùng bind nội bộ với CORE-T43. Player API không phục vụ trang này.

Phụ thuộc API CORE-T45: bật/tắt, hạn mức, phí, bảo trì, phiên bản, rollback trước hot-reload. CORE-T49 thêm `payouts.rewardBps` (10000 = thưởng 1:1).

## Mở trang

```bash
npm run build
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
REDIS_URL=redis://localhost:6379 \
ADMIN_INTERNAL_TOKEN=dev-only ADMIN_BIND_HOST=127.0.0.1 \
  node apps/backoffice/dist/server.js
```

Mở http://127.0.0.1:7080/games . `GET /` vẫn phục vụ UI quản lý người chơi CORE-T48. Đăng nhập bằng token nội bộ và UUID admin đã có hàng `admin_roles`. Process nạp vai từ PostgreSQL lúc khởi động.

## Form từng game

Chín game: Tài Xỉu, Slot, Baccarat, Poker, Tiến Lên, Ba Cây, Xóc Đĩa, Lô Đề, Bầu Cua.

Mỗi game có form riêng:

| Trường | API |
|---|---|
| Bật / tắt | `enabled` |
| Bảo trì | `maintenance` |
| Hạn mức bàn | `limits.minStakeXu` / `limits.maxStakeXu` |
| Tỷ lệ thưởng | `payouts.rewardBps` |
| Phí sàn | `fees.feeBps` |

Luồng: **Lưu phiên bản** (`PATCH`) → xem bảng phiên bản → **Rollback** nếu cần → **Hot-reload** (`POST .../reload`).

`CSKH` và `RISK_ANALYST` chỉ đọc. `SUPER_ADMIN` và `OPERATOR` được ghi.

Tab **Sự kiện** có mặt theo tên task. API sự kiện CORE-T38–T42 chưa có trên nhánh này; trang không tạo dữ liệu giả.

## Quyền và tiền

- Route `/admin/*` vẫn đòi `Authorization: Bearer $ADMIN_INTERNAL_TOKEN` và `X-Admin-User-Id`.
- `GET /games` phục vụ HTML cấu hình game, không mở `/admin` khi chưa xác thực. `GET /` vẫn là UI CORE-T48.
- `PATCH` với `currency` khác `xu` trả 400.
