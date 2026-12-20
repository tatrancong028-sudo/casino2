# CORE-T34 — UI/UX Sảnh chính (Lobby)

Thiết kế sảnh 9 game cho website xu ảo. Prototype: [`prototype/lobby/index.html`](../prototype/lobby/index.html). Token lấy từ CORE-T33: [`design/tokens.css`](../design/tokens.css).

Phụ thuộc: CORE-T33. Frontend tích hợp thật thuộc CORE-T35.

## 1. Mục tiêu

Người chơi vào sảnh, thấy đủ 9 game theo nhóm, đọc được mức bàn của từng game, và theo dõi jackpot đang chạy. Layout dùng được trên desktop và mobile. Không có nút nạp tiền.

## 2. Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Layout sảnh phân nhóm Game Bài, Mini/Phiên, Slot, Lô Đề | Thanh nhóm và 4 khối trong prototype |
| Thanh Jackpot chạy realtime | Dải jackpot cập nhật số mỗi 1,2 giây trên prototype |
| Hiển thị mức bàn của từng game trên sảnh | Mỗi thẻ game ghi khoảng mức bàn và các mức cụ thể |
| Đủ 9 game | Tài Xỉu, Slot, Baccarat, Poker, Tiến Lên, Ba Cây, Xóc Đĩa, Lô Đề, Bầu Cua |
| Desktop và mobile | Breakpoint 768px, một cột trên mobile, hai cột trên desktop |

## 3. Nhóm game

| Nhóm | Game |
|---|---|
| Game Bài | Baccarat, Poker, Tiến Lên, Ba Cây |
| Mini/Phiên | Tài Xỉu, Xóc Đĩa, Bầu Cua |
| Slot | Slot |
| Lô Đề | Lô Đề |

Thanh điều hướng có **Tất cả** và bốn nhóm. Bấm một nhóm thì chỉ hiện khối đó.

## 4. Bố cục

Desktop từ 768px:

- Thanh trên: thương hiệu, số người online, số dư khả dụng.
- Thanh jackpot nằm ngay dưới, cuộn ngang nếu hết chỗ.
- Thanh nhóm dính dưới jackpot.
- Lưới thẻ 2 cột. Slot và Lô Đề mỗi nhóm một thẻ rộng vừa.

Mobile dưới 768px:

- Thanh trên xếp thương hiệu, ví, rồi số online.
- Nhóm game cuộn ngang.
- Mỗi game một thẻ, ảnh thu nhỏ bên trái, mức bàn đọc được không cần mở bàn.

## 5. Thẻ game

Mỗi thẻ hiện:

- Tên game
- Số người online mẫu
- Mô tả ngắn
- **Mức bàn** bằng số xu
- Chip từng mức
- Nút **Xem mức bàn** mở danh sách bàn

Mức bàn trên prototype là số mẫu để duyệt layout. Hạn mức thật do backoffice cấu hình ở CORE-T45 / CORE-T49.

| Game | Mức bàn mẫu trên sảnh |
|---|---|
| Baccarat | 2.000–20.000 / 10.000–100.000 / 50.000–500.000 xu |
| Poker | Buy-in 4.000–10.000 / 20.000–50.000 / 80.000–200.000 xu |
| Tiến Lên | 1.000 / 5.000 / 20.000 xu |
| Ba Cây | 1.000 / 5.000 / 10.000 xu |
| Tài Xỉu | 1.000 / 5.000 / 10.000 xu |
| Xóc Đĩa | 1.000 / 5.000 / 10.000 xu |
| Bầu Cua | 500 / 2.000 / 5.000 xu |
| Slot | 100 / 500 / 1.000 xu mỗi vòng |
| Lô Đề | 1.000 / 5.000 / 10.000 xu mỗi điểm |

Nút **Vào bàn** trên hộp mức bàn đang tắt. Vào bàn thật thuộc CORE-T35 và từng game.

## 6. Jackpot realtime

Prototype giả lập nguồn realtime bằng bộ đếm nội bộ. Số trên thanh tăng đều để duyệt chuyển động. Bản frontend CORE-T35 nhận giá trị từ WS Gateway.

Các quỹ hiện trên thanh: Tài Xỉu, Slot, Xóc Đĩa, Bầu Cua, Baccarat. `prefers-reduced-motion: reduce` dừng vòng lặp, vẫn hiện số.

## 7. Nhận diện

- Nền `--color-bg`, thẻ `--color-bg-elevated`, điểm nhấn `--color-gold`.
- Chữ Be Vietnam Pro, số xu IBM Plex Mono.
- Linh vật mèo trên thanh trên. Bầu Cua dùng 6 icon mascot. Game bài dùng lá bài vector.

## 8. Ngoài phạm vi

- Kết nối WS, lọc yêu thích, banner sự kiện: CORE-T35.
- Chat và marquee thắng lớn: CORE-T37.
- Luật và UI từng bàn game: task UI của từng game.
