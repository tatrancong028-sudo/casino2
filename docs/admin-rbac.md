# CORE-T43 — RBAC admin, audit log, mạng nội bộ

Xu ảo. Không có thanh toán tiền thật.

Schema: [`db/schema/002_admin_rbac.sql`](../db/schema/002_admin_rbac.sql).
Code: [`apps/backoffice`](../apps/backoffice).
API người chơi: [`apps/api-gateway`](../apps/api-gateway). Không mount route `/admin`.

## 1. Bốn vai

| Vai | Quyền chính |
|---|---|
| `SUPER_ADMIN` | Mọi quyền, kể cả gán vai |
| `OPERATOR` | Đọc vai, đọc audit, đọc người chơi, đọc/ghi cấu hình game, nhập/duyệt kết quả Lô Đề |
| `CSKH` | Hỗ trợ người chơi, tra cứu, khóa/mở tài khoản, đọc cấu hình |
| `RISK_ANALYST` | Đọc audit, đọc rủi ro, tra cứu người chơi, đọc cấu hình, đọc kết quả Lô Đề |

Bảng `admin_roles` gắn `users.id` (CORE-T02) với một vai.

## 2. Audit trước / sau

Mỗi thay đổi ghi `admin_audit_log`:

- `before_value` — ảnh chụp trước
- `after_value` — ảnh chụp sau
- actor, vai, action, resource

Gán vai và sửa cấu hình đều đi qua `withAudit`. Mỗi lần đổi ghi một hàng `casino.admin_audit_log` với `before_value` và `after_value`. Request bị từ chối quyền không ghi thay đổi. Cấu hình từng game (CORE-T45) dùng cùng quyền `game.config.read` / `game.config.write`; xem [`docs/game-config.md`](game-config.md).

Process admin (`AdminStore.fromEnv`) bắt buộc `DATABASE_URL`, ghi audit vào PostgreSQL, và đọc vai từ `casino.admin_roles`.

## 3. API quản trị không public

- Process **backoffice** phục vụ `/admin/*`.
- Process **api-gateway** chỉ có route người chơi (`GET /health` ở bản này). Path `/admin` trả 404.
- Bind mặc định: `ADMIN_BIND_HOST=127.0.0.1`, `ADMIN_BIND_PORT=7080`.
- Host `0.0.0.0` hoặc `::` bị từ chối lúc khởi động.
- Production: bind NIC nội bộ hoặc loopback sau VPN / bastion. Không publish cổng admin ra internet, không đưa cổng đó vào load balancer public.

Biến môi trường: [`.env.example`](../.env.example).

## 4. Xác thực admin trên nhánh này

Nhánh này chưa có CORE-T06 (đăng nhập JWT). Việc đó nằm trên PR #5 (`cursor/core-p0-infra-auth-ledger-0c1c`), không thuộc base PR #4.

Tạm thời API nội bộ yêu cầu:

- `Authorization: Bearer $ADMIN_INTERNAL_TOKEN`
- `X-Admin-User-Id` trỏ tới user đã có hàng `admin_roles`

Chưa gắn JWT / session người chơi. Khi CORE-T06 vào cùng cây commit, thay header user-id bằng principal lấy từ access token, vẫn giữ RBAC và audit.

Khởi động nội bộ:

```bash
npm run build
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
ADMIN_INTERNAL_TOKEN=dev-only ADMIN_BIND_HOST=127.0.0.1 \
  node apps/backoffice/dist/server.js
```

Mặc định process chỉ lắng nghe `127.0.0.1:7080`. Không gắn entry này vào `api-gateway`.
