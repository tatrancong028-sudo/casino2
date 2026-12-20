# Đặc tả luật game P0

Xu ảo là đơn vị duy nhất. Xu không đổi thành tiền thật. Không có nạp, rút, hay cổng thanh toán.

Mỗi file dưới đây đủ để backend làm FSM, cửa cược, công thức trả thưởng, phí, hũ hoặc hệ số, và case biên mà không phải đoán số.

| Task | Game | File |
|---|---|---|
| TX-T01 | Tài Xỉu | [tai-xiu.md](tai-xiu.md) |
| SL-T01 | Slot | [slot.md](slot.md) |
| XD-T01 | Xóc Đĩa | [xoc-dia.md](xoc-dia.md) |
| BCU-T01 | Bầu Cua | [bau-cua.md](bau-cua.md) |

Hạch toán xu theo [`docs/ledger-spec.md`](../ledger-spec.md). `game_code` khớp schema: `tai-xiu`, `slot`, `xoc-dia`, `bau-cua`.

## Quy ước chung

- Mọi số xu là số nguyên. Game làm tròn trước khi gọi Ledger. Phép chia dùng `floor` về 0.
- Đặt cược chỉ được nhận sau khi Ledger `LOCK` thành công.
- Đồng hồ phiên lấy giờ server. Client chỉ hiển thị.
- Một bàn mặc định mã `main` cho mỗi game phiên, trừ khi cấu hình mở thêm bàn.
- Cấu hình trong từng file là mặc định P0. Backoffice được đổi trong khoảng ghi ở file đó. Đổi cấu hình chỉ áp dụng từ phiên hoặc lượt quay kế tiếp.
