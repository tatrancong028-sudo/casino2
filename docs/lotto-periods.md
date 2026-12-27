# LD-T03 — Kỳ quay Lô Đề và cut-off

Bám [`docs/games/lo-de.md`](games/lo-de.md). Xu ảo. Múi giờ `Asia/Ho_Chi_Minh` (UTC+7).

Code: [`apps/game-workers/src/lotto`](../apps/game-workers/src/lotto).
Schema: [`db/schema/003_lotto_periods.sql`](../db/schema/003_lotto_periods.sql).

## 1. Lịch

| Kỳ | Cut-off | Giờ quay |
|---|---|---|
| Miền Nam | 16:05:00 cùng ngày | 16:15 |
| Miền Trung | 17:05:00 | 17:15 |
| Miền Bắc | 18:05:00 | 18:15 |
| `FAST_1M` | Giây 50 của phút trước giờ quay | Mỗi phút, giây 00 |
| `FAST_5M` | 20 giây trước giờ quay | Phút chia hết cho 5, giây 00 |

Vé nhận khi timestamp server **nhỏ hơn** cut-off. Đúng `16:05:00.000` thì từ chối.

## 2. Cronjob

Process `apps/game-workers` gọi `startGameWorkers()` khi chạy entry `dist/index.js`. Cron `startLottoCron` tick mỗi giây:

`LottoPeriodBook.tick(now)` và `startLottoCron`:

1. Mở kỳ 3 miền trong ngày lúc 00:00 ICT.
2. Sau cut-off 3 miền, mở kỳ ngày hôm sau.
3. Giữ kỳ quay nhanh đang nhận vé; ngay sau cut-off mở kỳ kế.
4. Chuyển `OPEN` → `CUTOFF` khi `now >= cutoff_at`.

## 3. Khóa vé

- Sau cut-off: từ chối vé mới.
- Sau cut-off: từ chối hủy vé đã nhận.
- Trước cut-off: hủy được. Hoàn xu qua Ledger thuộc LD-T05 / CORE-T14.

API đặt vé đầy đủ là LD-T05. Task này chỉ cổng nhận/hủy theo kỳ.

## 4. Việc chưa làm

Sinh kết quả quay nhanh và nhập/duyệt KQXS: [`docs/lotto-draw.md`](lotto-draw.md) (LD-T04). API đặt vé (LD-T05), settlement (LD-T07).
