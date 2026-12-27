# SL-T02 — UI máy Slot

Prototype: [`prototype/games/slot/`](../../prototype/games/slot/). Luật: [`docs/games/slot.md`](../games/slot.md). Biểu tượng: [`design/assets/slot/`](../../design/assets/slot/).

Xu ảo. Không có nạp, rút, hay thanh toán tiền thật.

## Chủ đề và 12 biểu tượng

Máy tối, viền vàng xu, theo token [`design/tokens.css`](../../design/tokens.css).

| Nhóm | Biểu tượng |
|---|---|
| Thường | `TEN`, `JACK`, `QUEEN`, `KING`, `ACE`, `COIN`, `BELL`, `BAR`, `SEVEN` |
| Wild | `WILD` — thay biểu tượng trả line |
| Scatter | `SCATTER` — đếm trên cả 15 ô, mở Free Spins |
| Bonus | `BONUS` — từ 3 ô mở thưởng Bonus |

## Khung 3×5

5 cuộn, mỗi cuộn 3 hàng. Desktop: khung máy bên trái, danh sách 12 biểu tượng bên phải. Mobile: một cột. Ở khung 390px, khung quay và nút Spin / Auto / Turbo nằm đủ trong màn, không bị cắt ngang.

Mức tổng cược 50–50.000, bước 50. 25 line luôn mở. Hiện hũ Mini / Minor / Major / Grand.

## Điều khiển

- **Spin**: quay 5 cuộn, dừng lần lượt từ trái sang phải.
- **Auto**: chọn 10 / 25 / 50 vòng, hoặc Dừng.
- **Turbo**: rút ngắn thời gian dừng cuộn.

## Big Win

Khi xu thắng ≥ 20 lần tổng cược, gắn lớp [`design/big-win.css`](../../design/big-win.css): chữ THẮNG LỚN, quầng sáng, 6 đồng xu. Bấm hoặc Escape để đóng. Lượt Spin đầu của prototype ra mẫu thắng lớn để xem hiệu ứng.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Chủ đề Slot, 12 biểu tượng | Bộ SVG Thường / Wild / Scatter / Bonus |
| Khung 3×5 | 5 cuộn × 3 hàng |
| Spin / Auto / Turbo | Hàng nút dưới khung máy |
| Hiệu ứng Big Win | Lớp Big Win dùng chung |
| Desktop và mobile | Khung 1280 / 390 và breakpoint 768px |
