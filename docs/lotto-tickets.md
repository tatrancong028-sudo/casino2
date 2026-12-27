# LD-T05 — API đặt vé Lô Đề

Bám [`docs/games/lo-de.md`](games/lo-de.md) và kỳ quay [`docs/lotto-periods.md`](lotto-periods.md). Xu ảo. Ledger là nơi duy nhất đổi số dư.

Code: [`apps/game-workers/src/lotto`](../apps/game-workers/src/lotto). REST: API Gateway.

## 1. Đặt vé

`POST /lotto/tickets` với JWT.

Một vé có nhiều dòng. Mỗi dòng một loại cược, một bộ số, và số điểm nguyên `>= 1`.

- Lô 2, Đề, Xiên, Lô trượt: đúng 2 chữ số `00`–`99`. `7` bị từ chối.
- Lô 3 và 3 càng: đúng 3 chữ số `000`–`999`.
- Xiên 2/3/4 và Lô trượt 4: đúng số lượng số khác nhau.

Tiền Lock = giá 1 điểm theo miền × điểm × số cửa trên dòng. Bao lô Bắc / quay nhanh 2.300 xu; Nam / Trung 1.800 xu. Các loại còn lại 100 xu.

Idempotency key Ledger: `lotto:lock:{ky_id}:{user_id}:{ticket_seq}`.

## 2. Trần

Từ chối cả vé khi vượt:

- trần điểm / user / số (hoặc tổ hợp) / kỳ
- trần điểm / user / loại / kỳ
- trần số toàn hệ thống trên cùng đài, loại, và bộ số

Không nhận một phần.

## 3. Cut-off

Timestamp server phải nhỏ hơn `cutoff_at`. Đúng giờ cut-off: từ chối đặt vé và từ chối hủy vé đã nhận.

Trước cut-off, `POST /lotto/tickets/{id}/cancel` hoàn 100% xu đã Lock qua `REFUND`.

## 4. Endpoint

| Method | Path | Việc |
|---|---|---|
| GET | `/lotto/periods` | Kỳ đang `OPEN` |
| POST | `/lotto/tickets` | Validate, tính xu, Lock, nhận vé |
| GET | `/lotto/tickets/{id}` | Vé của user |
| POST | `/lotto/tickets/{id}/cancel` | Hủy trước cut-off, hoàn xu |

Màn chọn số LD-T08 gọi các endpoint này: [`docs/ui/lo-de.md`](ui/lo-de.md).
