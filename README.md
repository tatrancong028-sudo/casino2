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
| BC-T01, PK-T01, TL-T01, 3C-T01, LD-T01 | Luật Baccarat, Poker, Tiến Lên, Ba Cây, Lô Đề | [docs/games/README.md](docs/games/README.md) |
| CORE-T26 | CSPRNG và Provably Fair | [docs/provably-fair.md](docs/provably-fair.md) |
| CORE-T29 | Bộ bài 52/36, Fisher-Yates, shoe Baccarat | [docs/deck.md](docs/deck.md) |
| TL-T03 | Combo validator Tiến Lên | [docs/tien-len-combos.md](docs/tien-len-combos.md) |
| TL-T04 | Tới trắng, chặt chồng, thối, cóng | [docs/tien-len-rules.md](docs/tien-len-rules.md) |
| PK-T03 | Đánh giá tay bài 7 lá Texas Hold'em | [docs/poker-eval.md](docs/poker-eval.md) |
| PK-T04 | Chia main pot, side pot và split pot | [docs/poker-pots.md](docs/poker-pots.md) |
| 3C-T03 | Bộ máy tính điểm Ba Cây và so bài | [docs/ba-cay-score.md](docs/ba-cay-score.md) |
| CORE-T43 | RBAC admin, audit log, API nội bộ | [docs/admin-rbac.md](docs/admin-rbac.md) |
| LD-T03 | Mở kỳ Lô Đề và cut-off | [docs/lotto-periods.md](docs/lotto-periods.md) |

## Môi trường dev

Cần Node.js 22 và Docker Compose.

```bash
cp .env.example .env
docker compose up -d postgres redis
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

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.
