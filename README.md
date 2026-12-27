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
| BC-T01, PK-T01, TL-T01, 3C-T01, LD-T01, BCU-T01, TX-T01 | Luật Baccarat, Poker, Tiến Lên, Ba Cây, Lô Đề, Bầu Cua, Tài Xỉu | [docs/games/README.md](docs/games/README.md) |
| BC-T02, PK-T02, TL-T02, 3C-T02, LD-T02, BCU-T02, TX-T02, SL-T02 | UI bàn Baccarat, Poker, Tiến Lên, Ba Cây, Lô Đề, Bầu Cua, Tài Xỉu, Slot | [docs/ui/README.md](docs/ui/README.md), [prototype/games/](prototype/games/) |
| CORE-T26 | CSPRNG và Provably Fair | [docs/provably-fair.md](docs/provably-fair.md) |
| CORE-T43 | RBAC admin, audit log, API nội bộ | [docs/admin-rbac.md](docs/admin-rbac.md) |
| LD-T03 | Mở kỳ Lô Đề và cut-off | [docs/lotto-periods.md](docs/lotto-periods.md) |
| SL-T03 | Engine toán Slot: ma trận 3x5 và 25 paylines | [docs/games/slot.md](docs/games/slot.md), [apps/game-workers/src/slot/math.ts](apps/game-workers/src/slot/math.ts) |
| SL-T04 | Free Spins, hệ số nhân và Bonus, lưu state để resume | [docs/games/slot.md](docs/games/slot.md), [apps/game-workers/src/slot/session.ts](apps/game-workers/src/slot/session.ts), [db/schema/004_slot_free_spins.sql](db/schema/004_slot_free_spins.sql) |
| SL-T06 | Mô phỏng Monte Carlo 10 triệu lượt kiểm chứng RTP | [docs/games/slot-rtp-report.md](docs/games/slot-rtp-report.md), [apps/game-workers/src/slot/simulate.ts](apps/game-workers/src/slot/simulate.ts) |
| CORE-T44 | API quản lý người chơi | [docs/player-admin.md](docs/player-admin.md) |
| LD-T04 | Sinh kết quả quay nhanh và nhập/duyệt KQXS | [docs/lotto-draw.md](docs/lotto-draw.md) |
| CORE-T48 | Giao diện Backoffice quản lý user | [docs/player-admin-ui.md](docs/player-admin-ui.md) |
| CORE-T45 | API cấu hình game động, phiên bản, Redis hot-reload | [docs/game-config.md](docs/game-config.md) |
| CORE-T49 | UI Backoffice cấu hình 9 game | [docs/backoffice-games.md](docs/backoffice-games.md) |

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
npm run simulate:slot-rtp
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
- Tài Xỉu: http://localhost:8080/prototype/games/tai-xiu/

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.
