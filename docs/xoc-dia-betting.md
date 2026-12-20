# XD-T04 — API/WS đặt cược Xóc Đĩa, Rebet/x2, Risk Cap

`game_code`: `xoc-dia`. Xu ảo. Không có tiền thật.

FSM phiên: [`docs/xoc-dia-fsm.md`](xoc-dia-fsm.md). Luật bàn: [`docs/games/xoc-dia.md`](games/xoc-dia.md). Sổ cái: [`docs/ledger-spec.md`](ledger-spec.md).

## 1. Cửa và pha

Sáu cửa: `EVEN`, `ODD`, `FOUR_RED`, `FOUR_WHITE`, `THREE_RED`, `THREE_WHITE`.

Chỉ nhận đặt, rebet, và x2 khi FSM XD-T03 đang `BETTING`. `SHAKING`, `LOCKING`, và `OPENING` từ chối lệnh.

## 2. Khóa xu

Mỗi lệnh đặt gọi Ledger `LOCK` với idempotency key. Available không đủ thì từ chối cả lệnh. Worker không ghi sổ cái.

## 3. Rebet và x2

- Rebet chép các cửa và số xu đã nhận ở phiên liền trước của cùng bàn.
- x2 đặt thêm đúng bằng tổng đang có trên từng cửa hiện tại.

Từng cửa kiểm tra trần và số dư như lệnh đặt mới. Cửa không qua bị liệt kê trong `rejected`; cửa khác vẫn nhận.

## 4. Trần

Hạn mức đọc từ cấu hình Backoffice (`getXocDiaGameConfig`):

| Tham số | Mặc định P0 |
|---|---:|
| `userMaxEvenOdd` | 100000 |
| `userMaxThreeOne` | 20000 |
| `userMaxFourSame` | 5000 |
| `tableMaxFourRed` | 20000 |
| `tableMaxFourWhite` | 20000 |

Cửa 1:12 (`FOUR_RED`, `FOUR_WHITE`) chịu trần tổng bàn. Mọi cửa chịu hạn mức cá nhân. Lệnh làm vượt một trong hai trần bị từ chối.

## 5. Snapshot công khai

API và WS chỉ phát `publicXocDiaSnapshot`: pha, hash server seed, tổng cửa, và mặt quân khi `OPENING`. Không broadcast instance FSM, quân chưa mở, hay server seed.

## 6. HTTP và WS

- `GET /xoc-dia/tables/:tableId`
- `POST /xoc-dia/tables/:tableId/bets` `{ door, amount, idempotencyKey? }`
- `POST /xoc-dia/tables/:tableId/rebet`
- `POST /xoc-dia/tables/:tableId/x2`
- WS: `xoc-dia.bet`, `xoc-dia.rebet`, `xoc-dia.x2`, `xoc-dia.snapshot`

POST cần JWT. Settlement thuộc XD-T05.
