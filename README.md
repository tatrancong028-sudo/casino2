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
| CORE-T26 | CSPRNG và Provably Fair | [docs/provably-fair.md](docs/provably-fair.md), [packages/shared](packages/shared) |
| CORE-T27 | FSM phiên BETTING → LOCKING → REVEALING → PAYOUT | [docs/session-fsm.md](docs/session-fsm.md), [apps/game-workers](apps/game-workers) |
| CORE-T28 | Room Manager và matchmaking PvP | [docs/pvp-rooms.md](docs/pvp-rooms.md), [apps/game-workers](apps/game-workers) |
| 3C-T03 | Bộ máy tính điểm Ba Cây và so bài | [docs/ba-cay-score.md](docs/ba-cay-score.md) |
| 3C-T04 | Quản lý Chương Ba Cây | [docs/ba-cay-banker.md](docs/ba-cay-banker.md) |
| PK-T01 | Đặc tả Poker Texas Hold'em | [docs/games/poker.md](docs/games/poker.md) |
| PK-T05 | FSM bàn Poker | [docs/poker-fsm.md](docs/poker-fsm.md), [apps/game-workers/src/poker](apps/game-workers/src/poker) |
| BCU-T01 | Đặc tả luật Bầu Cua | [docs/games/bau-cua.md](docs/games/bau-cua.md) |
| BCU-T03 | Session FSM Bầu Cua và CSPRNG 3 xúc xắc | [docs/bau-cua-fsm.md](docs/bau-cua-fsm.md), [apps/game-workers](apps/game-workers) |
| BCU-T04 | API/WS đặt nhiều cửa Bầu Cua, Rebet, hạn mức | [docs/bau-cua-bets.md](docs/bau-cua-bets.md), [apps/game-workers](apps/game-workers) |
| XD-T01 | Đặc tả luật Xóc Đĩa | [docs/games/xoc-dia.md](docs/games/xoc-dia.md) |
| XD-T03 | FSM Xóc Đĩa SHAKING → BETTING → LOCKING → OPENING, 4 xu CSPRNG | [docs/xoc-dia-fsm.md](docs/xoc-dia-fsm.md), [apps/game-workers](apps/game-workers) |
| TX-T01 | Đặc tả luật Tài Xỉu | [docs/games/tai-xiu.md](docs/games/tai-xiu.md) |
| TX-T03 | FSM phiên Tài Xỉu 45s / 5s / 10s, 3 xúc xắc CSPRNG | [docs/tai-xiu-fsm.md](docs/tai-xiu-fsm.md), [apps/game-workers](apps/game-workers) |
| TX-T04 | API/WS đặt cược Tài Xỉu, Lock xu, cân cửa FIFO | [docs/tai-xiu-bets.md](docs/tai-xiu-bets.md), [apps/game-workers](apps/game-workers) |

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

Prototype đăng nhập không gọi API. Mật khẩu `otp` mở bước OTP. OTP đúng là `123456`. Mật khẩu `sai` hiện lỗi đăng nhập.
