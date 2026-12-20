# CORE-T06 — API đăng ký, đăng nhập, JWT refresh

Account service xử lý đăng ký, đăng nhập, cấp và thu hồi token. API Gateway mở REST. Xu tân thủ đi qua Ledger, không ghi thẳng số dư.

Không có OAuth (CORE-T53) và không có 2FA (CORE-T54).

## 1. Mật khẩu

- Băm Argon2id, lưu `user_credentials.password_hash`, `password_algo = argon2id`.
- Tối thiểu 8 ký tự.

## 2. Định danh

Đăng ký nhận mật khẩu và **một** trong các định danh: `username`, `email`, hoặc `phone`. Có thể gửi thêm định danh khác nếu muốn.

Schema bắt buộc `users.username`. Khi đăng ký chỉ bằng email hoặc chỉ bằng SĐT, Account sinh username duy nhất từ định danh đó. Người chơi vẫn đăng nhập được bằng email hoặc SĐT đã đăng ký.

Đăng nhập nhận `identifier` là username, email, hoặc SĐT.

Username: `a-z`, `0-9`, `_`, dài 3–32. Schema: [`db/schema/001_core.sql`](../db/schema/001_core.sql).

## 3. Token

- Access token: JWT HS256, mặc định 15 phút, claim `sub` và `sid`.
- Refresh token: chuỗi ngẫu nhiên. DB chỉ lưu SHA-256 ở `sessions.refresh_token_hash`.
- `POST /auth/refresh` xoay refresh token, thu hồi session cũ.
- `POST /auth/logout` thu hồi refresh token hoặc session của access token.

Schema chỉ cho một session `revoked_at IS NULL` trên mỗi user. Đăng nhập mới thu hồi session đang mở để thỏa unique index. Đá phiên theo thiết bị và fingerprint thuộc CORE-T07.

## 4. Xu tân thủ

Sau khi tạo user, Account gọi Ledger `GRANT` với key `account:grant:signup:{user_id}`. Mặc định 1000 xu (`NEW_USER_GRANT_XU`). Available tăng theo mẫu GRANT trong [`docs/ledger-spec.md`](ledger-spec.md).

## 5. Endpoint

| Method | Path | Việc |
|---|---|---|
| POST | `/auth/register` | Tạo user, GRANT xu tân thủ, cấp token |
| POST | `/auth/login` | Đăng nhập username, email, hoặc SĐT |
| POST | `/auth/refresh` | Cấp access token mới, xoay refresh token |
| POST | `/auth/logout` | Thu hồi refresh token |

Chạy local:

```bash
npm run build
JWT_SECRET=dev-only-change-me-use-32-chars-min \
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
npm run start:api
```

## 6. Việc task này chưa làm

- OAuth: CORE-T53
- 2FA OTP: CORE-T54
- Rate limit: CORE-T08
- Frontend nối form: CORE-T10
