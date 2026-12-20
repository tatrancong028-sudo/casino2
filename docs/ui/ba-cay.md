# 3C-T02 — UI bàn Ba Cây

Prototype: [`prototype/games/ba-cay/`](../../prototype/games/ba-cay/). Luật: [`docs/games/ba-cay.md`](../games/ba-cay.md).

## 8 ghế

Desktop: lưới 4×2. Mobile: lưới 2×4, mỗi ghế còn tên, cược chính, gà, và 3 lá nhỏ. Ghế Chương có viền vàng và nhãn **Chương**.

## Chương, gà, biên

Thanh trên bàn: huy hiệu Chương (chữ CH) và ô **Tổng gà**. Khu **Cược biên** liệt kê lời mời, chọn ghế, gửi mời, nhận lời mời. Chương không nằm trong danh sách mời biên.

Nút Cược chính, Góp gà, Lật bài mẫu chỉ đổi trạng thái prototype.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Bố cục 8 ghế gọn gàng trên mobile | Lưới 2 cột, lá `card--xs` |
| Hiển thị rõ biểu tượng Chương | Huy hiệu CH và nhãn trên ghế |
| Tổng gà | Ô Tổng gà, cập nhật khi góp |
| Khu vực cược biên | Panel mời / nhận biên |
| Desktop và mobile | Lưới 4 cột / 2 cột |
