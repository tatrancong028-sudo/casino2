# LD-T04 — Sinh kết quả quay nhanh và nhập/duyệt KQXS

Bám [`docs/games/lo-de.md`](games/lo-de.md). Xu ảo. Kết quả 3 miền chỉ là dãy số để so vé giải trí.

Code:

- Bảng giải và CSPRNG: [`packages/shared/src/lotto-prizes.ts`](../packages/shared/src/lotto-prizes.ts)
- Sổ kết quả: [`packages/shared/src/lotto-results.ts`](../packages/shared/src/lotto-results.ts), PostgreSQL [`packages/shared/src/lotto-results-pg.ts`](../packages/shared/src/lotto-results-pg.ts)
- Worker quay nhanh: [`apps/game-workers/src/lotto/draw.ts`](../apps/game-workers/src/lotto/draw.ts)
- API admin: [`apps/backoffice/src/lotto-admin.ts`](../apps/backoffice/src/lotto-admin.ts)
- Schema: [`db/schema/004_lotto_results.sql`](../db/schema/004_lotto_results.sql)

## 1. Cấu trúc giải

| Kỳ | Bảng |
|---|---|
| `FAST_1M`, `FAST_5M`, Miền Bắc | 27 giải, Đặc biệt 5 chữ số |
| Miền Nam, Miền Trung | 18 giải, Đặc biệt 6 chữ số, mỗi đài một bảng |

Quay nhanh luôn dùng cấu trúc Miền Bắc 27 giải. Không lấy KQXS 3 miền cho kỳ nhanh. WBS ghi 27/18 vì engine kiểm tra cả hai cấu trúc: 27 cho quay nhanh và Miền Bắc, 18 cho nhập KQXS Nam/Trung.

Mỗi giải đủ số chữ số, giữ số 0 đứng trước. Chữ số lấy từ `csprngInt` / CSPRNG. Không dùng `Math.random`.

## 2. Quay nhanh

Cron `startLottoCron` sau cut-off, khi `now >= drawAt`:

1. Sinh bảng 27 giải bằng CSPRNG.
2. Ghi `casino.lotto_results` nguồn `csprng`, tự `approved`.
3. Chuyển kỳ `CUTOFF` → `RESULTED`.
4. Gọi lại không sinh bảng mới. Unique `(product, period_key, station)` giữ bảng cũ sau restart.

Admin không nhập và không sửa kết quả quay nhanh.

## 3. Nhập / đồng bộ / duyệt KQXS

API nội bộ backoffice, cùng token và `X-Admin-User-Id` như [`docs/admin-rbac.md`](admin-rbac.md):

| Method | Path | Việc |
|---|---|---|
| `GET` | `/admin/lotto/results` | Đọc bảng kết quả |
| `POST` | `/admin/lotto/results/enter` | Nhập tay, trạng thái `pending` |
| `POST` | `/admin/lotto/results/sync` | Đồng bộ một bảng KQXS đã có, vẫn `pending` |
| `POST` | `/admin/lotto/results/approve` | Duyệt bảng đủ giải |

Process backoffice đọc `casino.admin_roles` theo `X-Admin-User-Id`. `OPERATOR` và `SUPER_ADMIN` được nhập, đồng bộ, duyệt. `CSKH` bị từ chối. `RISK_ANALYST` chỉ đọc.

Worker và backoffice cùng đọc/ghi `casino.lotto_results`. `GET /admin/lotto/results?product=FAST_1M` trả bảng worker đã sinh.

Bảng thiếu giải hoặc sai số chữ số bị từ chối. Kỳ 3 miền chưa duyệt không chuyển `RESULTED`. Settlement (LD-T07) chỉ chạy trên kết quả đã duyệt.

Mỗi lần nhập, đồng bộ, duyệt ghi `admin_audit_log` trước/sau.

Đồng bộ ở task này nhận payload bảng giải từ admin. Chưa gọi nguồn KQXS bên ngoài.

## 4. Việc chưa làm

API đặt vé (LD-T05), engine so khớp (LD-T06), batch settlement (LD-T07).
