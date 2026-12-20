# TX-T02 — UI bàn Tài Xỉu

Prototype: [`prototype/games/tai-xiu/`](../../prototype/games/tai-xiu/). Luật: [`docs/games/tai-xiu.md`](../games/tai-xiu.md).

## Bố cục

Desktop: bàn nỉ bên trái, bảng cầu 100 phiên bên phải. Mobile: một cột. Bàn, 3 xúc xắc, và nút cược nằm trên khung 390px, không bị cắt ngang.

Mặt bàn có đồng hồ phiên 60s (đặt cược 45s, cân cửa 5s, mở bát 10s), hũ Bão, và hai cửa **Xỉu** / **Tài**. Mỗi phiên chỉ đặt một cửa. Chip 10 / 50 / 100 / 500 / 1.000. Có Xóa cược, Tất tay, Xác nhận cược.

## Bát và 3 xúc xắc

Bát úp trên ba viên xúc xắc trong pha đặt cược. **Lắc bát** chạy hiệu ứng lắc. **Mở bát** hoặc kéo bát lên (nặn) hiện 3 mặt xúc xắc và tổng điểm. Bão hiện khi 3 mặt giống nhau.

## Bảng cầu

100 phiên gần nhất: hạt Tài / Xỉu / Bão kèm tổng điểm, thống kê số phiên, và dãy tổng 12 phiên cuối. Nút − / + thu phóng 60%–160%. Nút Thu gọn / Mở rộng.

## Popup lịch sử cược

Nút **Lịch sử cược** mở hộp thoại: phiên, cửa, số đặt, hoàn cân cửa, cược hiệu lực, kết quả, xu nhận. Đóng bằng nút, nền mờ, hoặc Escape.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Màn hình bàn cược | Hai cửa Tài / Xỉu, chip, tổng xu từng cửa |
| 3 viên xúc xắc | Hàng xúc xắc dưới bát, hiện mặt khi mở |
| Bảng cầu lịch sử 100 phiên | Panel cầu 100 hạt + thống kê |
| Popup lịch sử cược | Hộp thoại Lịch sử cược |
| Desktop và mobile | Khung 1280 / 390 và breakpoint 768px |
