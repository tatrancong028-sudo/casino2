# TL-T02 — UI bàn Tiến Lên

Prototype: [`prototype/games/tien-len/`](../../prototype/games/tien-len/). Luật: [`docs/games/tien-len.md`](../games/tien-len.md).

## Tay bài

13 lá xếp quạt trên desktop. Chạm để chọn hoặc bỏ chọn; lá chọn nâng lên. Trên mobile, 13 lá nằm trong hai hàng để mọi lá còn trên màn hình và bấm được.

## Nút

- **Xếp bài**: sắp hạng 3 → 2, chất Bích → Chuồn → Rô → Cơ.
- **Đánh**: đưa các lá đã chọn ra giữa bàn.
- **Bỏ lượt**: bỏ chọn, giữ nguyên tay.

## Chặt heo

Nút **Xem chặt heo** phủ bàn bằng chữ CHẶT HEO, vệt sáng chéo, và đổi bài giữa bàn thành ba đôi thông đè heo Cơ. `prefers-reduced-motion` tắt animation, vẫn giữ chữ.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Tay bài dễ chọn trên mobile | Hai hàng lá trên khung 390, chạm để chọn, lá nâng lên |
| Nút Xếp bài / Đánh / Bỏ lượt | Hàng nút dưới tay bài |
| Hiệu ứng hình ảnh chặt heo | Overlay CHẶT HEO |
| Desktop và mobile | Quạt 13 lá trên desktop; hai hàng lá trên khung 390 |
