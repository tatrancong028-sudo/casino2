# LD-T08 — UI chọn đài, kỳ quay và số Lô Đề

Màn hình: [`prototype/games/lo-de/`](../../prototype/games/lo-de/). Luật: [`docs/games/lo-de.md`](../games/lo-de.md). API: [`docs/lotto-tickets.md`](../lotto-tickets.md).

Xu ảo. Không có đường tiền thật.

## Việc người chơi làm

- Đăng nhập hoặc tạo tài khoản. Số dư lấy từ ví trên API đăng nhập và từ phản hồi đặt vé. Không có ví thứ hai trên trình duyệt.
- Chọn kỳ đang `OPEN` từ `GET /lotto/periods`. Nam và Trung chọn đài.
- Chọn loại cược đã có trên vé LD-T05: Bao lô 2/3, Đề đầu, Đề đuôi, 3 càng, Xiên 2/3/4, Lô trượt 4.
- Chọn số trên bảng 00–99. Loại 3 chữ số dùng hàng trăm cộng bảng 00–99.
- Bộ chọn nhanh: đầu, đuôi, chẵn, lẻ, kép, ngẫu nhiên, nhập nhanh.
- Đổi loại cược giữ kỳ, đài, điểm và các dòng đã thêm. Bộ số 2 chữ số và 3 chữ số được nhớ riêng.
- Tổng **xu cần đặt** và **tiền thắng dự kiến** đổi theo lựa chọn. Bao lô hiện thắng dự kiến theo 1 nháy.
- **Đặt vé** gọi `POST /lotto/tickets`. Lỗi API hiện trên banner.

## Giá dùng trên UI

Khớp [`docs/games/lo-de.md`](../games/lo-de.md): Bao lô Bắc / quay nhanh 2.300 xu, Nam / Trung 1.800 xu, các loại còn lại 100 xu. Tiền thắng dự kiến dùng cột trả khi trúng, mỗi điểm.

## Xem local

```bash
npm run build
JWT_SECRET=dev-only-change-me-use-32-chars-min \
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
REDIS_URL=redis://localhost:6379 \
npm run start:api
python3 -m http.server 8080
```

Mở http://localhost:8080/prototype/games/lo-de/

API Gateway cho CORS từ trang tĩnh. Query `?api=` đổi gốc API nếu cần.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Chọn đài / kỳ quay | Danh sách kỳ mở và chọn đài Nam/Trung |
| Bảng 00–99 và chọn nhanh | Bảng số, đầu/đuôi/chẵn/lẻ/kép/ngẫu nhiên |
| Đổi loại cược mượt | Giữ ngữ cảnh vé, tính lại tổng ngay |
| Tự tính xu đặt và thắng dự kiến | Khối tổng trên vé đang soạn |
| Responsive | Layout 2 cột từ 768px, 1 cột trên mobile |
