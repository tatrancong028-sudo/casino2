# casino2

Website game giải trí dùng xu ảo. Xu không đổi thành tiền thật. Repo này chưa có thanh toán tiền thật.

## Task P0 đã có trong repo

| Task | Nội dung | Chỗ xem |
|---|---|---|
| CORE-T01 | Kiến trúc tổng thể (HLD) | [docs/hld.md](docs/hld.md) |
| CORE-T02 | ERD User, Wallet, Ledger, Session | [docs/erd.md](docs/erd.md), [db/schema/001_core.sql](db/schema/001_core.sql) |
| CORE-T03 | Monorepo, Docker Compose, lint/build, CI | [docs/repo-layout.md](docs/repo-layout.md) |
| CORE-T09 | UI đăng nhập, đăng ký, quên mật khẩu | [docs/ui-auth.md](docs/ui-auth.md), [prototype/auth/index.html](prototype/auth/index.html) |
| CORE-T04 | PostgreSQL, Redis persistence/Pub/Sub, PgBouncer | [docs/infra.md](docs/infra.md), [docker-compose.yml](docker-compose.yml) |
| CORE-T06 | API đăng ký, đăng nhập, JWT refresh | [docs/auth-api.md](docs/auth-api.md), [apps/account](apps/account), [apps/api-gateway](apps/api-gateway) |
| CORE-T07 | Single session, fingerprint, thiết bị tin cậy | [docs/auth-api.md](docs/auth-api.md) |
| CORE-T08 | Rate limit Redis Sliding Window theo IP, user, fingerprint | [apps/api-gateway/src/rate-limit.ts](apps/api-gateway/src/rate-limit.ts) |
| CORE-T53 | OAuth Google và Facebook; liên kết hoặc tạo tài khoản, cấp JWT | [docs/auth-api.md](docs/auth-api.md) |
| CORE-T54 | 2FA OTP bật/tắt, gửi và xác thực, khóa khi sai quá số lần | [docs/auth-api.md](docs/auth-api.md) |
| CORE-T13 | Đặc tả ví xu ảo và sổ cái | [docs/ledger-spec.md](docs/ledger-spec.md) |
| CORE-T14 | Ledger lock, refund, settlement | [apps/ledger](apps/ledger), [docs/ledger-spec.md](docs/ledger-spec.md) |
| CORE-T33 | Design system và nhận diện | [docs/design-system.md](docs/design-system.md), [prototype/design-system/index.html](prototype/design-system/index.html) |
| CORE-T34 | UI sảnh 9 game | [docs/ui-lobby.md](docs/ui-lobby.md), [prototype/lobby/index.html](prototype/lobby/index.html) |
| CORE-T51 | Test plan E2E hệ thống lõi | [docs/test-plan.md](docs/test-plan.md) |
| CORE-T10 | Frontend Auth, JWT refresh, route riêng tư | [docs/auth-frontend.md](docs/auth-frontend.md), [apps/web](apps/web) |

## Môi trường dev

Cần Node.js 22 và Docker Compose.

```bash
cp .env.example .env
docker compose up -d postgres redis pgbouncer
npm ci
npm run db:schema
npm run lint
npm run build
npm test
```

## Xem prototype

Từ thư mục repo:

```bash
python3 -m http.server 8080
```

- Đăng nhập: http://localhost:8080/prototype/auth/
- Design system: http://localhost:8080/prototype/design-system/
- Sảnh: http://localhost:8080/prototype/lobby/

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.

## Frontend Auth (CORE-T10)

```bash
npm run build
# terminal 1
JWT_SECRET=dev-only-change-me-use-32-chars-min \
DATABASE_URL=postgres://casino:casino@localhost:5432/casino \
REDIS_URL=redis://localhost:6379 \
OTP_SENDER=dev \
npm run start:api
# terminal 2
npm run start:web
```

Mở http://127.0.0.1:4173/login. Form gọi API Gateway. Route `/sanh` yêu cầu phiên hợp lệ.
