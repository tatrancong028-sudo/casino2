# casino2

Website game giải trí dùng xu ảo. Xu không đổi thành tiền thật. Repo này chưa có thanh toán tiền thật.

## Task P0 đã có trong repo

| Task | Nội dung | Chỗ xem |
|---|---|---|
| CORE-T01 | Kiến trúc tổng thể (HLD) | [docs/hld.md](docs/hld.md) |
| CORE-T02 | ERD User, Wallet, Ledger, Session | [docs/erd.md](docs/erd.md), [db/schema/001_core.sql](db/schema/001_core.sql) |
| CORE-T03 | Monorepo, Docker Compose, lint/build, CI | [docs/repo-layout.md](docs/repo-layout.md) |
| CORE-T09 | UI đăng nhập, đăng ký, quên mật khẩu | [docs/ui-auth.md](docs/ui-auth.md), [prototype/auth/index.html](prototype/auth/index.html) |
| CORE-T13 | Đặc tả ví xu ảo và sổ cái | [docs/ledger-spec.md](docs/ledger-spec.md) |
| CORE-T33 | Design system và nhận diện | [docs/design-system.md](docs/design-system.md), [prototype/design-system/index.html](prototype/design-system/index.html) |
| BC-T01, PK-T01, TL-T01, 3C-T01, LD-T01, BCU-T01 | Luật Baccarat, Poker, Tiến Lên, Ba Cây, Lô Đề, Bầu Cua | [docs/games/README.md](docs/games/README.md) |
| BC-T02, PK-T02, TL-T02, 3C-T02, LD-T02, BCU-T02 | UI bàn Baccarat, Poker, Tiến Lên, Ba Cây, Lô Đề, Bầu Cua | [docs/ui/README.md](docs/ui/README.md), [prototype/games/](prototype/games/) |

## Môi trường dev

Cần Node.js 22 và Docker Compose.

```bash
cp .env.example .env
docker compose up -d postgres redis
npm ci
npm run db:schema
npm run lint
npm run build
```

## Xem prototype

Từ thư mục repo:

```bash
python3 -m http.server 8080
```

- Đăng nhập: http://localhost:8080/prototype/auth/
- Design system: http://localhost:8080/prototype/design-system/
- Bàn chơi P0: http://localhost:8080/prototype/games/
- Bầu Cua: http://localhost:8080/prototype/games/bau-cua/

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.
