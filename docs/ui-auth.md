# CORE-T09 — UI/UX Đăng nhập, Đăng ký & Quên mật khẩu

Đặc tả màn hình xác thực cho website game xu ảo. Prototype HTML/CSS: [`prototype/auth/index.html`](../prototype/auth/index.html).

Phạm vi màn hình:

- Đăng nhập
- Đăng ký
- Quên mật khẩu
- Nhập OTP
- Đặt mật khẩu mới

Có lối vào đăng nhập OAuth và bước nhập OTP. Không có màn hình nạp tiền.

## 1. Mục tiêu

Người chơi vào được tài khoản trên desktop và mobile. Form nói rõ lỗi. Khi cần xác thực thêm, người chơi nhập OTP 6 số. Người chơi cũng bắt đầu được đăng nhập OAuth từ màn đăng nhập và đăng ký.

## 2. Luồng

```mermaid
flowchart TD
  Login[Đăng nhập]
  Register[Đăng ký]
  Forgot[Quên mật khẩu]
  OAuth[Đăng nhập OAuth]
  OTP[Nhập OTP]
  NewPass[Mật khẩu mới]
  Done[Vào sảnh - ngoài phạm vi task này]

  Login -->|Sai thông tin| Login
  Login -->|2FA đang bật| OTP
  Login -->|Thành công| Done
  Login --> OAuth
  Register --> OAuth
  OAuth -->|Cần xác thực SĐT hoặc email| OTP
  Register -->|Form hợp lệ| OTP
  Forgot -->|Gửi mã| OTP
  OTP -->|Sai hoặc hết hạn| OTP
  OTP -->|Từ đăng ký hoặc OAuth| Done
  OTP -->|Từ quên mật khẩu| NewPass
  OTP -->|Từ đăng nhập 2FA| Done
  NewPass --> Login
```

## 3. Bố cục responsive

Breakpoint: **768px**. Dưới 768px dùng layout mobile. Từ 768px dùng layout desktop.

### Desktop

- Nền tối, linh vật và tên sản phẩm bên trái.
- Thẻ form rộng tối đa 420px bên phải.
- Nút OAuth nằm dưới form, sau đường kẻ “hoặc”.
- Lỗi hiện ngay dưới field, và một banner phía trên nút gửi khi lỗi thuộc cả form.

### Mobile

- Một cột, lề 16px.
- Linh vật thu nhỏ trên đầu thẻ.
- Nút chính cao tối thiểu 48px, full chiều ngang.
- Ô OTP là 6 ô riêng, mỗi ô một số, bàn phím số.
- Không phụ thuộc hover. Mọi hành động bấm được.

Prototype có hai khung xem: Desktop 1280 và Mobile 390, để đối chiếu cùng một trạng thái.

## 4. Màn hình Đăng nhập

Field:

| Field | Bắt buộc | Ghi chú |
|---|---|---|
| Tài khoản | Có | Username, email, hoặc số điện thoại |
| Mật khẩu | Có | Nút hiện / ẩn |
| Ghi nhớ thiết bị | Không | Checkbox |

Hành động:

- Nút **Đăng nhập**
- Link **Quên mật khẩu**
- Link **Tạo tài khoản**
- Nút **Tiếp tục với Google**
- Nút **Tiếp tục với Facebook**

Hai nút OAuth là lối vào Google và Facebook, danh sách nhà cung cấp đã chốt cho CORE-T53. Backend xác minh token thật khi đã cấu hình `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `FACEBOOK_APP_ID`, và `FACEBOOK_APP_SECRET`.

Sau khi bấm OAuth, prototype chuyển sang bước OTP với nhãn “Xác thực tài khoản OAuth”.

## 5. Màn hình Đăng ký

Field:

| Field | Bắt buộc | Quy tắc trên UI |
|---|---|---|
| Username | Có | 4–20 ký tự, chữ, số, gạch dưới |
| Email hoặc SĐT | Có | Một trong hai |
| Mật khẩu | Có | Tối thiểu 8 ký tự |
| Nhập lại mật khẩu | Có | Khớp mật khẩu |
| Đồng ý điều khoản giải trí | Có | Checkbox |

Hành động: **Đăng ký**, lối OAuth, link về đăng nhập.

Đăng ký thành công về mặt form thì sang OTP. Chưa vào sảnh khi chưa xác thực OTP.

## 6. Màn hình Quên mật khẩu

Bước 1: nhập email hoặc SĐT, bấm **Gửi mã**.

Bước 2: nhập OTP.

Bước 3: mật khẩu mới và nhập lại. Thành công thì về đăng nhập, kèm thông báo đã đổi mật khẩu.

Không hiện mật khẩu cũ. Không gửi mật khẩu mới qua màn hình.

## 7. Bước nhập OTP

Dùng cho bốn ngữ cảnh. Tiêu đề đổi theo ngữ cảnh:

| Ngữ cảnh | Tiêu đề | Sau khi đúng |
|---|---|---|
| Đăng nhập 2FA | Xác thực đăng nhập | Vào phiên |
| Đăng ký | Xác thực tài khoản | Hoàn tất đăng ký |
| OAuth | Xác thực tài khoản OAuth | Hoàn tất liên kết |
| Quên mật khẩu | Xác thực để đặt lại mật khẩu | Sang mật khẩu mới |

UI OTP:

- 6 ô số.
- Dòng phụ: mã đã gửi tới email hoặc SĐT đã che, ví dụ `09****321`.
- Đếm ngược gửi lại: 60 giây. Hết giờ mới hiện **Gửi lại mã**.
- Link đổi tài khoản, quay về form trước.

## 8. Trạng thái lỗi và xác thực

Mỗi trạng thái có chữ, không chỉ đổi màu viền.

| Mã UI | Khi nào | Hiển thị |
|---|---|---|
| `empty` | Bỏ trống field bắt buộc | “Vui lòng nhập …” dưới field |
| `format` | Email, SĐT, username sai dạng | Câu lỗi cụ thể dưới field |
| `mismatch` | Hai mật khẩu khác nhau | “Mật khẩu nhập lại không khớp” |
| `auth` | Sai tài khoản hoặc mật khẩu | Banner “Tài khoản hoặc mật khẩu không đúng” |
| `locked` | Sai quá số lần | Banner “Tài khoản tạm khóa. Thử lại sau.” |
| `rate` | Gửi quá nhiều | Banner “Bạn thao tác quá nhanh. Đợi rồi thử lại.” |
| `otp_invalid` | OTP sai | “Mã OTP không đúng” và xóa 6 ô |
| `otp_expired` | OTP hết hạn | “Mã OTP đã hết hạn. Hãy gửi lại mã.” |
| `otp_locked` | Sai OTP quá số lần | Khóa bước OTP, hiện thời gian chờ |
| `oauth_denied` | Người dùng hủy OAuth | Banner “Đăng nhập OAuth chưa hoàn tất” |
| `success` | Đúng | Banner xanh, ngắn |

Focus vào field lỗi đầu tiên. Nút gửi bị vô hiệu khi đang gửi, nhãn đổi thành “Đang xử lý…”.

Màu lỗi dùng token `--color-danger`. Màu thành công dùng `--color-success`. Xem [`design/tokens.css`](../design/tokens.css).

## 9. Nội dung chữ

Giọng ngắn, tiếng Việt.

- Đăng nhập: “Chào mừng trở lại”
- Đăng ký: “Tạo tài khoản”
- Quên mật khẩu: “Lấy lại mật khẩu”
- OTP: “Nhập mã gồm 6 số”
- Chân trang: “Game giải trí bằng xu ảo. Xu không đổi thành tiền thật.”

## 10. Khả năng tiếp cận

- Mỗi input có `label`.
- Lỗi gắn với field bằng `aria-describedby`.
- Banner lỗi dùng `role="alert"`.
- Thứ tự tab: field, nút chính, OAuth, link phụ.
- Tương phản chữ trên nền tối theo bảng màu design system.

## 11. Prototype làm được gì

Mở `prototype/auth/index.html` qua một static server.

- Chuyển Đăng nhập, Đăng ký, Quên mật khẩu, OTP, Mật khẩu mới.
- Bấm gửi khi trống để xem lỗi field.
- Dùng tài khoản `demo` và mật khẩu `sai` để xem lỗi đăng nhập. Mật khẩu `khoa` hiện tài khoản tạm khóa. OTP `000000` hiện mã hết hạn.
- Dùng mật khẩu `otp` để vào bước OTP.
- OTP đúng của prototype là `123456`. Mã khác hiện lỗi OTP.
- Nút OAuth mở bước OTP.
- Đổi khung Desktop / Mobile.

Prototype không gọi API. Frontend đã nối form nằm ở [`apps/web`](../apps/web). Xem [`docs/auth-frontend.md`](auth-frontend.md).

## 12. Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Responsive Desktop/Mobile | Mục 3, CSS trong prototype |
| Trạng thái lỗi | Mục 8, prototype hiện được các lỗi |
| Xác thực OTP | Mục 7, màn OTP |
| Lối vào đăng nhập OAuth | Mục 4 và 5, nút OAuth trên đăng nhập và đăng ký |
| Bước nhập OTP | Màn OTP dùng chung cho 2FA, đăng ký, OAuth, quên mật khẩu |
