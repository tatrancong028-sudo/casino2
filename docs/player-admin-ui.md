# CORE-T48 — Giao diện Backoffice quản lý user và lịch sử giao dịch

Xu ảo. Không có nạp, rút, hay thanh toán tiền thật.

Màn hình nằm trên process **backoffice**, cùng bind nội bộ của CORE-T43. Player API không phục vụ UI này và không mount `/admin`.

Phụ thuộc: CORE-T44 trên nhánh `cursor/core-t44-player-admin-e7e9`.

## Mở màn hình

```bash
npm run build
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
ADMIN_INTERNAL_TOKEN=dev-only ADMIN_BIND_HOST=127.0.0.1 \
  node apps/backoffice/dist/server.js
```

Mở `http://127.0.0.1:7080/`. Đăng nhập bằng `X-Admin-User-Id` đã có hàng `admin_roles` và token nội bộ.

## Tiêu chí

| Yêu cầu | Chỗ đáp ứng |
|---|---|
| Bảng tìm kiếm | Form ID / username / IP gọi `GET /admin/players` |
| Bộ lọc nâng cao | `status`, `createdFrom`, `createdTo`, `minAvailable`, `maxAvailable` gửi cùng API |
| Khóa / mở | `POST /admin/players/:id/lock` và `/unlock` |
| Chi tiết sổ cái | `GET /admin/players/:id/ledger` đọc `ledger_journals` + `ledger_entries` |
| Lịch sử ván bài | `GET /admin/players/:id/history`. `rounds: []` hiện trạng thái trống từ API, không bịa ván |

CORE-T44 chưa có endpoint sổ cái. Task này thêm bản đọc trên cùng process admin, cùng quyền `player.read`. Không tạo sổ cái thứ hai.

## Quyền

Giống CORE-T44. Tra cứu, sổ cái, lịch sử: bốn vai. Khóa / mở: `SUPER_ADMIN` và `CSKH`.
