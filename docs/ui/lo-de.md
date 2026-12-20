# LD-T02 — UI Lô Đề giải trí

Prototype: [`prototype/games/lo-de/`](../../prototype/games/lo-de/). Luật: [`docs/games/lo-de.md`](../games/lo-de.md).

Kỳ 3 miền và quay nhanh chỉ là nguồn số trong hệ thống. Không mua vé số thật.

## Chọn số

Bảng 00–99, 10 cột. Chạm để chọn. Mobile giữ 10 cột, ô cao tối thiểu 36px.

Chọn nhanh:

- **Đầu** 0–9: mười số cùng chữ số đầu.
- **Đuôi** 0–9: mười số cùng chữ số cuối.
- **Chẵn** / **Lẻ**.
- Ô nhập nhanh, ví dụ `07 45`.

Giỏ vé ghi loại, số, điểm. 1 điểm = 100 xu; Bao lô theo giá miền trong luật.

## Kết quả

Tab **27 giải** (Miền Bắc / quay nhanh) và **18 giải** (Nam / Trung). Đổi kỳ thì đổi bảng tương ứng.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Chọn số dễ dùng trên mobile | Bảng 00–99, nhập nhanh, giỏ vé |
| Chọn nhanh đầu / đuôi / chẵn / lẻ | Hàng nút phía trên bảng |
| Xem bảng kết quả 27/18 giải | Tab 27 / 18, đủ hàng giải |
| Desktop và mobile | Hai cột / một cột |
