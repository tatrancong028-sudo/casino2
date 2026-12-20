# casino2

Website game giải trí dùng xu ảo. Xu không đổi thành tiền thật. Repo này chưa có thanh toán tiền thật.

Ba task P0 đầu tiên:

| Task | Nội dung | Chỗ xem |
|---|---|---|
| CORE-T01 | Kiến trúc tổng thể (HLD) | [docs/hld.md](docs/hld.md) |
| CORE-T09 | UI đăng nhập, đăng ký, quên mật khẩu | [docs/ui-auth.md](docs/ui-auth.md), [prototype/auth/index.html](prototype/auth/index.html) |
| CORE-T33 | Design system và nhận diện | [docs/design-system.md](docs/design-system.md), [prototype/design-system/index.html](prototype/design-system/index.html) |

## Xem prototype

Từ thư mục repo:

```bash
python3 -m http.server 8080
```

- Đăng nhập: http://localhost:8080/prototype/auth/
- Design system: http://localhost:8080/prototype/design-system/

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.
