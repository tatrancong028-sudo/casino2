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
  shared/          Kiểu dùng chung, CSPRNG, bộ bài, Baccarat shoe, health helper
db/schema/         SQL lõi CORE-T02, RBAC CORE-T43, kỳ Lô Đề LD-T03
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

`npm run lint` chạy ESLint trên TypeScript, kiểm tra cây thư mục, và kiểm tra file Compose. `npm run build` biên dịch từng workspace.

## 5. CI

Workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) chạy khi có pull request hoặc push lên `main` và nhánh `cursor/**`:

1. Job `lint`
2. Job `build`, gồm `docker compose config`
3. Job `schema`, áp `db/schema/001_core.sql`, `002_admin_rbac.sql`, `003_lotto_periods.sql` lên PostgreSQL 16
4. Job `test`, chạy `npm test`

## 6. Deploy

Workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) chạy sau khi CI trên `main` thành công. Cách start trên host và khoảng trống production: [docs/deploy.md](deploy.md).
