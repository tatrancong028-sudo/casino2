# BC-T02 — UI bàn Baccarat

Prototype: [`prototype/games/baccarat/`](../../prototype/games/baccarat/). Luật: [`docs/games/baccarat.md`](../games/baccarat.md).

## Bố cục

Desktop: bàn nỉ bên trái, panel 5 bảng cầu bên phải. Mobile: một cột, bảng cầu nằm dưới bàn.

Khu chia bài tách Player và Banker, mỗi bên có nhãn, điểm, và tối đa 3 lá. Năm cửa cược: Player Pair, Player, Tie, Banker, Banker Pair. Banker ghi rõ thắng 6 điểm trả 0.5, không thu 5%.

Chip 10 / 50 / 100 / 500 / 1.000. Chạm cửa để cộng chip. Có Xóa cược, Chia bài mẫu, Xác nhận cược.

## 5 bảng cầu

Bead Plate, Big Road, Big Eye Boy, Small Road, Cockroach Pig. Nút − / + thu phóng 60%–160%. Nút Thu gọn / Mở rộng ẩn hoặc hiện panel.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Bố cục bàn cược trực quan | Cửa cược trên mặt bàn, chip, tổng từng cửa |
| Khu vực chia bài Player/Banker | Hai khối bài tách biệt, có điểm |
| Panel 5 bảng cầu thu phóng được | Panel phải / dưới, nút zoom và thu gọn |
| Desktop và mobile | Khung 1280 / 390 và breakpoint 768px |
