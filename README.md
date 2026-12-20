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
| CORE-T13 | Đặc tả ví xu ảo và sổ cái | [docs/ledger-spec.md](docs/ledger-spec.md) |
| CORE-T14 | Ledger lock, refund, settlement | [apps/ledger](apps/ledger), [docs/ledger-spec.md](docs/ledger-spec.md) |
| CORE-T33 | Design system và nhận diện | [docs/design-system.md](docs/design-system.md), [prototype/design-system/index.html](prototype/design-system/index.html) |
| CORE-T20 | WebSocket Gateway JWT và heartbeat | [docs/ws-gateway.md](docs/ws-gateway.md), [apps/ws-gateway](apps/ws-gateway) |
| CORE-T21 | Redis Pub/Sub user, bàn, toàn server | [docs/ws-gateway.md](docs/ws-gateway.md), [apps/ws-gateway](apps/ws-gateway) |
| CORE-T22 | Envelope JSON và mã lỗi dùng chung | [docs/ws-protocol.md](docs/ws-protocol.md), [packages/shared](packages/shared) |
| CORE-T24 | SDK WebSocket dùng chung cho 9 game | [docs/ws-sdk.md](docs/ws-sdk.md), [packages/ws-sdk](packages/ws-sdk) |
| CORE-T34 | UI/UX sảnh 9 game | [docs/ui-lobby.md](docs/ui-lobby.md), [prototype/lobby/index.html](prototype/lobby/index.html) |
| CORE-T35 | Frontend sảnh responsive | [docs/lobby-frontend.md](docs/lobby-frontend.md), [apps/lobby](apps/lobby) |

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
- Sảnh prototype CORE-T34: http://localhost:8080/prototype/lobby/

Frontend sảnh CORE-T35:

```bash
npm run build
npm run start:api
npm run start:ws
npm run start:lobby
```

Mở http://localhost:4174. Đăng nhập để SDK nhận số người online từ WS Gateway.

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.
