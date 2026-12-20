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
  backoffice/      CMS và quản trị
  game-workers/    Worker phiên, PvP, Slot, Lô Đề
packages/
  shared/          Kiểu dùng chung, health helper, envelope WS, time-offset
  ws-client/       Client reconnect, hydrate bàn, đồng bộ đồng hồ
  ws-sdk/          SDK WebSocket dùng chung cho 9 game
db/schema/         SQL lõi CORE-T02
docs/              HLD, ERD, ledger, UI, staging
design/            Token và tài nguyên nhận diện
prototype/         Màn hình tĩnh
infra/             Nginx origin, Cloudflare cache/WAF
ops/               Backup PostgreSQL, cert local
```

Message Queue chưa cài trong task này. CORE-T05 thêm broker. Compose gồm PostgreSQL, Redis, và PgBouncer. Chi tiết: [`docs/infra.md`](infra.md).

## 2. Git

- Nhánh mặc định: `main`.
- File văn bản dùng LF (`.gitattributes`, `.editorconfig`).
- `.gitignore` bỏ `node_modules`, `dist`, và file môi trường.
- Không commit mật khẩu. Mẫu biến local nằm ở `.env.example`.

## 3. Docker Compose

```bash
cp .env.example .env
docker compose up -d postgres redis pgbouncer
npm run db:schema
```

- PostgreSQL 16, cổng `5432`, database `casino`.
- PgBouncer, cổng `6432`, `pool_mode=session`.
- Redis 7, cổng `6379`, AOF + RDB, Pub/Sub.
- Schema mount tại `/schema` trong container Postgres.

## 4. Lint và build

Cần Node.js 22.

```bash
npm ci
npm run lint
npm run build
```

`npm run lint` chạy ESLint trên TypeScript, kiểm tra cây thư mục, và kiểm tra file Compose. `npm run build` biên dịch từng workspace.

## 5. CI

Workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) chạy khi có pull request hoặc push lên `main` và nhánh `cursor/**`:

1. Job `lint`
2. Job `build`, gồm `docker compose config`
3. Job `schema`, áp `db/schema/001_core.sql` lên PostgreSQL 16, rồi smoke backup `ops/backup/pg-backup.sh`
4. Job `test`, chạy test Auth, Ledger, và WS Gateway trên PostgreSQL 16
5. Overlay Compose staging/production: `docker compose -f docker-compose.yml -f docker-compose.staging.yml config` (và production)
