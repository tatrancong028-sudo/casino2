# CORE-T03 — Cấu trúc repo, môi trường dev & CI

Monorepo khớp ranh giới trong [`docs/hld.md`](hld.md). Bản đầu chạy chung một repo. Mỗi hộp HLD có thư mục riêng để tách process sau này.

Prototype đăng nhập và design system giữ nguyên ở `prototype/` và `design/`.

## 1. Cây thư mục

```text
apps/
  api-gateway/     REST, JWT, rate limit
  ws-gateway/      WebSocket, heartbeat
  account/         Đăng ký, đăng nhập, session
  ledger/          Sổ cái xu ảo
  lobby/           Sảnh và presence
  event/           Nhiệm vụ, VIP, consumer sự kiện
  backoffice/      CMS và quản trị, UI người chơi ở `apps/backoffice/ui`, UI cấu hình 9 game ở `apps/backoffice/public`
  game-workers/    Worker phiên, PvP, Slot, Lô Đề
packages/
  shared/          Kiểu dùng chung, health helper
db/schema/         SQL lõi CORE-T02, RBAC CORE-T43, kỳ Lô Đề LD-T03, Free Spins Slot SL-T04, kết quả LD-T04, cấu hình game CORE-T45, tỷ lệ thưởng CORE-T49
docs/              HLD, ERD, ledger, UI
design/            Token và tài nguyên nhận diện
prototype/         Màn hình tĩnh
```

Message Queue chưa cài trong task này. CORE-T05 thêm broker. Compose hiện chỉ gồm PostgreSQL và Redis cho môi trường dev.

## 2. Git

- Nhánh mặc định: `main`.
- File văn bản dùng LF (`.gitattributes`, `.editorconfig`).
- `.gitignore` bỏ `node_modules`, `dist`, và file môi trường.
- Không commit mật khẩu. Mẫu biến local nằm ở `.env.example`.

## 3. Docker Compose

```bash
cp .env.example .env
docker compose up -d postgres redis
npm run db:schema
```

- PostgreSQL 16, cổng `5432`, database `casino`.
- Redis 7, cổng `6379`, bật AOF.
- Schema mount tại `/schema` trong container Postgres.

## 4. Lint và build

Cần Node.js 22.

```bash
npm ci
npm run lint
npm run build
```

`npm run lint` chạy ESLint trên TypeScript, kiểm tra cây thư mục, và kiểm tra file Compose. `npm run build` biên dịch từng workspace. `npm run simulate:slot-rtp` chạy mô phỏng RTP Slot 10 triệu lượt trả phí và ghi [`docs/games/slot-rtp-report.md`](games/slot-rtp-report.md).

## 5. CI

Workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) chạy khi có pull request hoặc push lên `main` và nhánh `cursor/**`:

1. Job `lint`
2. Job `build`, gồm `docker compose config`
3. Job `schema`, áp `db/schema/001_core.sql`, `002_admin_rbac.sql`, `003_lotto_periods.sql`, `004_slot_free_spins.sql`, `004_lotto_results.sql`, `005_game_config.sql`, `006_game_payout.sql` lên PostgreSQL 16
4. Job `test`, chạy `npm test`
