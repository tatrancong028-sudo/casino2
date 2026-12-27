# Đặc tả luật game P0

Xu ảo là đơn vị duy nhất. Xu không đổi thành tiền thật. Không có nạp, rút, hay thanh toán tiền thật.

Các tài liệu dưới đây chốt luật nghiệp vụ để backend cài đặt mà không phải đoán. Mọi số xu là số nguyên. Game Worker làm tròn trước khi gọi Ledger theo [`docs/ledger-spec.md`](../ledger-spec.md).

| Task | Game | Tài liệu |
|---|---|---|
| BC-T01 | Baccarat | [baccarat.md](baccarat.md) |
| PK-T01 | Poker Texas Hold'em | [poker.md](poker.md) |
| TL-T01 | Tiến Lên Miền Nam | [tien-len.md](tien-len.md) |
| 3C-T01 | Ba Cây | [ba-cay.md](ba-cay.md) |
| LD-T01 | Lô Đề giải trí | [lo-de.md](lo-de.md) |
| SL-T01 | Slot | [slot.md](slot.md) |
| BCU-T01 | Bầu Cua | [bau-cua.md](bau-cua.md) |
| TX-T01 | Tài Xỉu | [tai-xiu.md](tai-xiu.md) |

UI bàn chơi P0: [`docs/ui/README.md`](../ui/README.md).

Luật chung:

1. Ledger là nơi duy nhất đổi số dư. Worker Lock trước khi nhận cược hoặc buy-in, rồi Refund / Settle / chuyển PvP khi ván đóng.
2. Không có tiền thật. Kết quả 3 miền của Lô Đề chỉ là nguồn số để so vé giải trí.
3. Cấu hình hạn mức mặc định nằm trong từng tài liệu. Backoffice được đổi số trong khoảng đã ghi; không được đổi luật đã chốt.
