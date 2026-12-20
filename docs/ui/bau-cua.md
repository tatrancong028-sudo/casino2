# BCU-T02 — UI bàn Bầu Cua

Prototype: [`prototype/games/bau-cua/`](../../prototype/games/bau-cua/). Luật: [`docs/games/bau-cua.md`](../games/bau-cua.md).

Xu ảo. Không có nạp, rút, hay thanh toán tiền thật.

## Bố cục

Desktop và mobile đều một bàn nỉ lễ hội: đèn lồng hai góc, đồng hồ phiên 45s, đĩa, 3 xúc xắc, lưới 6 cửa. Mobile 390px giữ 3 cột linh vật, chip, và nút điều khiển trong khung, không cắt ngang.

Pha hiển thị theo BCU-T01: Lắc đĩa 2s, Đặt cược 30s, Khóa bàn 3s, Mở kết quả 10s.

## Sáu linh vật

Đồ họa vector lễ hội, nét rõ, mặt thân thiện:

| Cửa | File |
|---|---|
| Bầu | [`design/assets/bau-cua/bau.svg`](../../design/assets/bau-cua/bau.svg) |
| Cua | [`design/assets/bau-cua/cua.svg`](../../design/assets/bau-cua/cua.svg) |
| Tôm | [`design/assets/bau-cua/tom.svg`](../../design/assets/bau-cua/tom.svg) |
| Cá | [`design/assets/bau-cua/ca.svg`](../../design/assets/bau-cua/ca.svg) |
| Gà | [`design/assets/bau-cua/ga.svg`](../../design/assets/bau-cua/ga.svg) |
| Nai | [`design/assets/bau-cua/nai.svg`](../../design/assets/bau-cua/nai.svg) |

Mỗi cửa đặt được độc lập. Chip 10 / 50 / 100 / 500 / 1.000. Có Xóa cược, Rebet, Xác nhận.

## Đĩa và 3 xúc xắc

Đĩa gỗ viền vàng úp trên 3 viên xúc xắc. **Lắc đĩa** chạy hiệu ứng lắc. **Mở đĩa** nhấc đĩa, hiện 3 mặt linh vật, đánh dấu cửa thắng và số lần xuất hiện `x1` / `x2` / `x3`. Kết quả mẫu: Cua · Gà · Cua, hệ số x2.

`prefers-reduced-motion: reduce` tắt animation lắc, vẫn giữ đĩa và mặt xúc xắc.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Bàn Bầu Cua 6 linh vật | Lưới 6 cửa, mỗi cửa một linh vật và tổng xu |
| 3 viên xúc xắc | Hàng xúc xắc dưới đĩa, hiện mặt linh vật khi mở |
| Hiệu ứng lắc đĩa | Nút Lắc đĩa và animation đĩa |
| Đồ họa 6 linh vật sắc nét, lễ hội thân thiện | SVG 128×128, mặt cười, màu lễ hội, đèn lồng |
| Desktop và mobile | Khung 1280 / 390 và breakpoint 768px |
