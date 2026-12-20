# CORE-T06 / T07 / T08 / T53 / T54 — Auth API

Account service xử lý đăng ký, đăng nhập, phiên, OAuth, 2FA và cấp token. API Gateway mở REST, kiểm tra JWT và rate limit. Xu tân thủ đi qua Ledger.

Xu là đơn vị ảo. Không có thanh toán tiền thật.

## 1. Mật khẩu

- Băm Argon2id, lưu `user_credentials.password_hash`, `password_algo = argon2id`.
- Tối thiểu 8 ký tự.

## 2. Định danh

Đăng ký nhận mật khẩu và **một** trong các định danh: `username`, `email`, hoặc `phone`. Có thể gửi thêm định danh khác nếu muốn.

Schema bắt buộc `users.username`. Khi đăng ký chỉ bằng email hoặc chỉ bằng SĐT, Account sinh username duy nhất từ định danh đó. Người chơi vẫn đăng nhập được bằng email hoặc SĐT đã đăng ký.

Đăng nhập nhận `identifier` là username, email, hoặc SĐT.

Username: `a-z`, `0-9`, `_`, dài 3–32. Schema: [`db/schema/001_core.sql`](../db/schema/001_core.sql).

Mọi request tạo phiên gửi fingerprint thiết bị qua header `x-device-fingerprint` hoặc field `fingerprint`. Độ dài 8–256 ký tự. Server lưu SHA-256 vào `user_devices.fingerprint_hash`.

## 3. Token và single session

- Access token: JWT HS256, mặc định 15 phút, claim `sub` và `sid`.
- Refresh token: chuỗi ngẫu nhiên. DB chỉ lưu SHA-256 ở `sessions.refresh_token_hash`.
- `POST /auth/refresh` xoay refresh token, thu hồi session cũ.
- `POST /auth/logout` thu hồi refresh token hoặc session của access token.

Mỗi user chỉ có một session `revoked_at IS NULL`. Đăng nhập từ thiết bị mới thu hồi session đang mở, ghi Redis `session:user:{user_id}`, và gắn `sessions.device_id`. Access token của phiên cũ bị từ chối vì session đã revoke.

## 4. Thiết bị tin cậy (CORE-T07)

- Lần đầu thấy fingerprint của user thì tạo hàng `user_devices` với `trusted = false`.
- Đăng nhập từ thiết bị lạ không đánh dấu thiết bị đó là tin cậy.
- `POST /auth/devices/trust` (đã đăng nhập, đúng fingerprint của session hiện tại) mới đặt `trusted = true`.
- `GET /auth/devices` trả danh sách thiết bị, cờ `trusted`, và thiết bị hiện tại.
- Cùng fingerprint không tạo quá `MAX_ACCOUNTS_PER_FINGERPRINT` tài khoản (mặc định 3) để hạn chế clone.

## 5. Rate limit (CORE-T08)

API Gateway dùng Redis Sliding Window:

| Phạm vi | Key | Mặc định / 60s |
|---|---|---|
| IP | `rl:ip:{ip}` và `rl:auth:ip:{ip}` | 120 / 30 |
| User | `rl:user:{user_id}` | 60 / 20 |
| Device fingerprint | `rl:fingerprint:{fp}` | 60 / 20 |

Vượt hạn mức trả `429` `{ "error": "RATE_LIMITED", "scope": "ip" | "user" | "fingerprint" }`. `/health` không bị giới hạn.

## 6. OAuth (CORE-T53)

WBS chưa chốt danh sách nhà cung cấp. Repo có interface `OAuthProvider` và một provider stub tên `stub`. Token stub là `stub.<payload>.<hmac>` ký bằng `JWT_SECRET` local. Token sai chữ ký hoặc sai dạng bị từ chối `INVALID_OAUTH_TOKEN`.

Google và Facebook xuất hiện trên prototype UI nhưng **chưa có credential thật**. Gọi hai provider đó trả `OAUTH_PROVIDER_NOT_CONFIGURED`. Không commit client secret.

Luồng:

1. Xác minh token với provider.
2. Nếu đã có `(provider, provider_subject)` thì đăng nhập user đó.
3. Nếu email trùng user hiện có thì liên kết identity.
4. Nếu chưa có user thì tạo tài khoản, GRANT xu tân thủ qua Ledger, rồi cấp JWT như đăng nhập thường.
5. Nếu user bật 2FA thì chưa cấp phiên cho đến khi OTP đúng.

`GET /auth/oauth/providers` liệt kê stub (bật) và google/facebook (`configured: false`).

## 7. 2FA OTP (CORE-T54)

- `POST /auth/2fa/enable` gửi OTP, chưa bật cờ.
- `POST /auth/2fa/enable/confirm` xác thực OTP rồi đặt `users.two_factor_enabled = true`.
- `POST /auth/2fa/disable` và `/confirm` tắt 2FA sau OTP đúng.
- Đăng nhập hoặc OAuth khi 2FA bật trả `{ requiresTwoFactor, challengeId, destination }` và **không** cấp access/refresh token.
- `POST /auth/otp/verify` cấp phiên khi OTP đúng.
- `POST /auth/otp/send` gửi lại OTP, trả `challengeId` mới.
- OTP 6 số, TTL mặc định 300 giây. Sai `OTP_MAX_ATTEMPTS` lần (mặc định 5) thì khóa bước xác thực `OTP_LOCKED`.

Local/dev dùng `OTP_SENDER=dev`: mã được ghi log `[dev-otp]`. Không cần nhà mạng SMS.

## 8. Xu tân thủ

Sau khi tạo user, Account gọi Ledger `GRANT` với key `account:grant:signup:{user_id}`. Mặc định 1000 xu (`NEW_USER_GRANT_XU`).

## 9. Endpoint

| Method | Path | Việc |
|---|---|---|
| POST | `/auth/register` | Tạo user, GRANT xu tân thủ, lưu fingerprint, cấp token |
| POST | `/auth/login` | Đăng nhập; nếu 2FA bật thì trả challenge OTP |
| POST | `/auth/oauth` | OAuth stub; liên kết hoặc tạo tài khoản |
| GET | `/auth/oauth/providers` | Danh sách provider |
| POST | `/auth/otp/send` | Gửi lại OTP |
| POST | `/auth/otp/verify` | Xác thực OTP đăng nhập, cấp phiên |
| POST | `/auth/2fa/enable` | Bắt đầu bật 2FA |
| POST | `/auth/2fa/enable/confirm` | Xác nhận bật 2FA |
| POST | `/auth/2fa/disable` | Bắt đầu tắt 2FA |
| POST | `/auth/2fa/disable/confirm` | Xác nhận tắt 2FA |
| GET | `/auth/devices` | Danh sách thiết bị |
| POST | `/auth/devices/trust` | Đánh dấu thiết bị hiện tại là tin cậy |
| POST | `/auth/refresh` | Cấp access token mới, xoay refresh token |
| POST | `/auth/logout` | Thu hồi refresh token |

Chạy local:

```bash
npm run build
JWT_SECRET=dev-only-change-me-use-32-chars-min \
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
REDIS_URL=redis://localhost:6379 \
npm run start:api
```

## 10. Việc chưa làm

- Frontend nối form: CORE-T10
- Credential OAuth Google/Facebook thật: chưa cấu hình
- Nhà mạng SMS thật: không bắt buộc; local dùng dev sender
