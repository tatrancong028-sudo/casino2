# CORE-T33 — Design System & Bộ nhận diện đồ họa

Nhận diện cho website game giải trí dùng xu ảo. Token CSS nằm ở [`design/tokens.css`](../design/tokens.css). Trang xem thử: [`prototype/design-system/index.html`](../prototype/design-system/index.html).

## 1. Tinh thần nhận diện

Tên sản phẩm dùng trong bộ nhận diện này: **Sảnh Xu**.

Cảm giác: bàn chơi tối, điểm nhấn vàng xu, chữ rõ trên mobile. Linh vật chính là chú mèo giữ hũ xu. Sáu linh vật Bầu Cua đi kèm như icon game, không thay linh vật chính.

Xu là đồ chơi trong game. Giao diện không dùng hình tiền mặt, thẻ ngân hàng, hay lời kêu gọi nạp tiền.

## 2. Bảng màu

| Token | Mã | Dùng cho |
|---|---|---|
| `--color-bg` | `#0B1220` | Nền trang |
| `--color-bg-elevated` | `#141C2E` | Thẻ, form, thanh điều hướng |
| `--color-bg-sunken` | `#070B14` | Nền sâu, overlay |
| `--color-felt` | `#0F3D2E` | Mặt bàn game |
| `--color-felt-deep` | `#0A2A20` | Viền bàn |
| `--color-gold` | `#E2B84A` | Nút chính, điểm nhấn |
| `--color-gold-strong` | `#F0C75E` | Hover, Big Win |
| `--color-gold-deep` | `#B8862E` | Viền vàng |
| `--color-ivory` | `#F4EFE4` | Chữ chính |
| `--color-text-muted` | `#B7C0D1` | Chữ phụ |
| `--color-danger` | `#E25B67` | Lỗi |
| `--color-success` | `#2FBF8A` | Thành công |
| `--color-suit-red` | `#C23B4A` | Cơ, Rô |
| `--color-suit-black` | `#1B1F2A` | Bích, Chuồn |
| `--color-card-face` | `#F7F4EE` | Mặt lá bài |

Chữ ivory trên nền `#0B1220` và chữ ink trên nút vàng là hai cặp tương phản chính.

## 3. Typography

Font: **Be Vietnam Pro** cho tiêu đề và nội dung. Font này có dấu tiếng Việt. Fallback: `Segoe UI`, sans-serif.

Số xu, OTP, và tỷ lệ dùng **IBM Plex Mono**.

| Token | Cỡ | Dùng cho |
|---|---|---|
| `--text-xs` | 12px | Chú thích |
| `--text-sm` | 14px | Label, lỗi field |
| `--text-md` | 16px | Nội dung, input |
| `--text-lg` | 20px | Tiêu đề thẻ |
| `--text-xl` | 28px | Tiêu đề màn hình |
| `--text-2xl` | 36px | Tên sản phẩm |
| `--text-win` | 48px | Chữ Big Win |

Độ đậm: 400 nội dung, 500 label, 700 tiêu đề và nút.

## 4. Khoảng cách, bo góc, điều khiển

- Lưới khoảng cách: 4, 8, 12, 16, 24, 32, 48.
- Bo góc: 8px input, 12px nút, 20px thẻ.
- Chiều cao control tối thiểu 48px.
- Desktop từ 768px.

Nút chính: nền `--color-gold`, chữ `--color-ink`. Nút phụ: nền trong, viền `--color-border`.

## 5. Linh vật

File SVG:

| File | Ý nghĩa |
|---|---|
| [`design/assets/mascots/mascot-cat.svg`](../design/assets/mascots/mascot-cat.svg) | Linh vật chính, mèo giữ hũ xu |
| [`design/assets/mascots/bau.svg`](../design/assets/mascots/bau.svg) | Bầu |
| [`design/assets/mascots/cua.svg`](../design/assets/mascots/cua.svg) | Cua |
| [`design/assets/mascots/tom.svg`](../design/assets/mascots/tom.svg) | Tôm |
| [`design/assets/mascots/ca.svg`](../design/assets/mascots/ca.svg) | Cá |
| [`design/assets/mascots/ga.svg`](../design/assets/mascots/ga.svg) | Gà |
| [`design/assets/mascots/nai.svg`](../design/assets/mascots/nai.svg) | Nai |

Quy cách icon linh vật Bầu Cua:

- Khung vuông 64×64, nền trong suốt.
- Hình đọc được ở 32px.
- Mỗi con một màu nhận diện, vẫn nằm trong bảng màu vàng / đỏ / xanh của hệ thống.
- Không viết chữ trong icon. Tên nằm ở label bên cạnh.

## 6. Bộ lá bài vector

Bộ 52 lá và mặt sau nằm trong [`design/assets/cards/`](../design/assets/cards/).

Quy cách:

- Tỷ lệ 5:7. File gốc 180×252.
- Mặt bài màu `--color-card-face`.
- Cơ và Rô dùng `--color-suit-red`. Bích và Chuồn dùng `--color-suit-black`.
- Góc trên trái ghi hạng và chất. Góc dưới phải xoay 180 độ.
- J, Q, K có khung giữa đơn giản. A có một chất lớn ở giữa.
- Mặt sau: nền `--color-card-back`, họa tiết vàng, không lộ hạng.

Ba Cây chỉ dùng 36 lá từ A đến 9. Tiến Lên, Poker, và Baccarat dùng đủ 52 lá. Cùng một bộ file.

Tên file: `as.svg` (Át bích), `heart-10.svg` không dùng; quy ước là `{rank}{suit}.svg` với suit `s` bích, `h` cơ, `d` rô, `c` chuồn. Rank: `a`, `2`…`9`, `10`, `j`, `q`, `k`. Ví dụ `10h.svg`, `kd.svg`. Mặt sau: `back.svg`.

## 7. Hiệu ứng thắng lớn (Big Win)

CSS: [`design/big-win.css`](../design/big-win.css).

Khi người chơi thắng lớn, khối Big Win hiện trên bàn hoặc giữa màn hình:

- Chữ **THẮNG LỚN** màu vàng, phóng từ nhỏ ra đủ.
- Quầng sáng vàng lan từ tâm.
- Sáu đồng xu rơi.
- Dòng số xu thắng bên dưới, font mono.

Thời lượng vòng hiệu ứng khoảng 1.6 giây, lặp khi lớp phủ còn mở. Người chơi bấm để đóng.

`prefers-reduced-motion: reduce` tắt animation, vẫn giữ chữ và số xu.

Big Win dùng chung cho Slot, nổ hũ, và các màn thắng lớn khác. Task UI từng game chỉ gắn lớp này, không vẽ lại hiệu ứng.

## 8. Thành phần dùng lại

Token phục vụ các thành phần sau. Task này cung cấp token và mẫu; component đầy đủ của bàn chơi nằm ở [`docs/game-ui.md`](game-ui.md) (CORE-T32).

- Nút chính, nút phụ, nút OAuth
- Input, checkbox, thông báo lỗi
- Thẻ form
- Lá bài
- Icon linh vật
- Lớp Big Win

Màn đăng nhập ở CORE-T09 dùng đúng các token này.

## 9. Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Bảng màu | Mục 2 và `design/tokens.css` |
| Typography | Mục 3 và token font |
| Icon linh vật | Mục 5 và file SVG mascot |
| Bộ lá bài vector | Mục 6 và `design/assets/cards/` |
| Hiệu ứng thắng lớn | Mục 7, `design/big-win.css`, trang design system |
| CSS token dùng lại | `design/tokens.css` |
