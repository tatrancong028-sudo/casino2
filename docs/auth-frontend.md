# CORE-T10 — Frontend Auth, Token & Auto-refresh

Frontend nằm ở [`apps/web`](../apps/web). Màn hình lấy bố cục CORE-T09: đăng nhập, đăng ký, OTP, Google và Facebook. Xu là đơn vị ảo.

## Luồng

- Đăng ký và đăng nhập gọi `POST /auth/register` và `POST /auth/login`. Đăng nhập nhận username, email, hoặc SĐT.
- Access token và refresh token lưu `localStorage`. Mọi API gắn `Authorization: Bearer` và `x-device-fingerprint`.
- Khi access token hết hạn hoặc API trả 401, client gọi `POST /auth/refresh` rồi gửi lại request đúng một lần.
- Route `/sanh` là route riêng tư. Không có phiên hợp lệ thì chuyển về `/login`.
- Nếu login hoặc OAuth trả `requiresTwoFactor`, frontend chưa lưu phiên. Người chơi nhập OTP, `POST /auth/otp/verify` xong mới lưu token.
- OAuth lấy token thật từ Google Identity Services hoặc Facebook SDK khi provider đã cấu hình, rồi gọi `POST /auth/oauth`. Thiếu credential thì hiện `OAUTH_PROVIDER_NOT_CONFIGURED`. Không giả đăng nhập thành công.

## Chạy local

Xem README. Web server cổng `4173` phục vụ static và proxy `/auth/*` sang API cổng `3000`.
