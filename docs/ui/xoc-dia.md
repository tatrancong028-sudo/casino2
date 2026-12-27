# XD-T02 — UI bàn Xóc Đĩa

Prototype: [`prototype/games/xoc-dia/`](../../prototype/games/xoc-dia/). Luật: [`docs/games/xoc-dia.md`](../games/xoc-dia.md).

## Bố cục

Desktop: bàn nỉ bên trái, bảng cầu Chẵn/Lẻ bên phải. Mobile: một cột. Bàn, bát đĩa, 6 ô cược, chip, và nút cược nằm trên khung 390px, không bị cắt ngang.

Mặt bàn có đồng hồ phiên (đặt cược 30s, khóa 3s, mở bát 10s) và đĩa với 4 quân vị. Chip 10 / 50 / 100 / 500 / 1.000. Có Xóa cược, Xóc đĩa, Mở bát, Xác nhận.

## Sáu ô cược

Chẵn (1:0.96), Lẻ (1:0.96), 4 Đỏ (1:12), 4 Trắng (1:12), 3 Đỏ 1 Trắng (1:2.6), 3 Trắng 1 Đỏ (1:2.6). Mỗi ô ghi tổng xu của người chơi. Được đặt nhiều cửa trong cùng phiên.

## Bát đĩa và 4 quân vị

Bát úp trên đĩa trong pha đặt cược. **Xóc đĩa** chạy hiệu ứng lắc. **Mở bát** hoặc kéo bát lên lộ 4 quân Đỏ hoặc Trắng. Quân Đỏ nền đỏ, chữ Đỏ. Quân Trắng nền trắng, chữ Trắng. Kết quả mẫu khi mở: 3 Đỏ 1 Trắng, Lẻ.

## Bảng lịch sử cầu

100 phiên gần nhất: hạt Chẵn xanh / Lẻ đỏ, số trên hạt là số quân Đỏ (0–4). Thống kê số phiên Chẵn, Lẻ và từng số quân Đỏ. Dãy 12 phiên cuối ghi số quân Đỏ và Chẵn/Lẻ. Nút − / + thu phóng 60%–160%. Nút Thu gọn / Mở rộng.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Bàn 6 ô cược rõ ràng | Lưới 2×3, tên cửa, tỷ lệ, tổng xu |
| Quân vị Đỏ / Trắng sắc nét | 4 quân tròn, màu và chữ Đỏ / Trắng |
| Bảng lịch sử Chẵn / Lẻ và số quân vị | Panel cầu 100 hạt + thống kê |
| Desktop và mobile | Khung 1280 / 390 và breakpoint 768px |
