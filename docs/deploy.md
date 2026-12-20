# Deploy from GitHub Actions

Xu ảo. Không có thanh toán tiền thật.

Workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) chỉ chạy sau khi workflow **CI** trên `main` kết thúc với kết quả thành công (push lên `main`). Job SSH vào host bằng các secret repository:

| Secret | Ý nghĩa |
|---|---|
| `DEPLOY_HOST` | Host SSH. Giá trị vận hành hiện tại: `191.215.57.87` |
| `DEPLOY_USER` | User SSH. Giá trị vận hành hiện tại: `root` |
| `DEPLOY_SSH_KEY` | Private key SSH. Không commit, không dán vào PR hay chat |

GitHub integration của agent không ghi được Actions secrets (HTTP 403). Người có quyền repo phải thêm ba secret trên trước khi deploy thật chạy được.

## Cách repo đang start

Trên `main` chưa có production start path riêng: không có `npm start`, không có systemd unit, không có Compose production.

Layout hiện có:

1. Hạ tầng dev: `docker compose up -d postgres redis` ([`docker-compose.yml`](../docker-compose.yml), [`README.md`](../README.md)).
2. Schema: `npm run db:schema` (file SQL trong [`db/schema/`](../db/schema/)). Các file này không idempotent (`CREATE TABLE` không `IF NOT EXISTS`), nên [`scripts/deploy-on-host.sh`](../scripts/deploy-on-host.sh) chỉ áp file khi bảng tương ứng chưa có.
3. Build: `npm ci` và `npm run build`.
4. Process đã có lệnh start:
   - backoffice: `node apps/backoffice/dist/server.js` ([`docs/admin-rbac.md`](admin-rbac.md))
   - game-workers: `node apps/game-workers/dist/index.js` (entry process trong [`apps/game-workers/src/index.ts`](../apps/game-workers/src/index.ts))

`api-gateway`, `ws-gateway`, `account`, `ledger`, `lobby`, và `event` trên `main` chưa có process listen. Deploy không bịa stack mới cho các service đó.

Checkout trên host: `/opt/casino2`. Process Node ghi pid ở `run/` và log ở `logs/`. Không có systemd. Host cần sẵn `git`, Docker Compose, Node.js 22, và `npm`. Schema chạy trong container Postgres.

Nếu `/opt/casino2/.env` chưa có, script copy [`.env.example`](../.env.example). Đổi `POSTGRES_PASSWORD`, `ADMIN_INTERNAL_TOKEN`, và các secret khác trên host. Không đưa giá trị đó vào git.

Compose staging/production, nginx, TLS nằm trên PR chưa merge, không thuộc `main`. Deploy này không dùng các file đó.

## Kiểm tra khi chưa có private key

Có thể review workflow, chạy CI (`lint`, `build`, `schema`, `test`) trên PR, và đọc script. Không SSH được khi chưa có `DEPLOY_SSH_KEY`. Sau khi merge, job `deploy` sẽ fail ở bước secret nếu ba secret chưa được thêm. Root login từ máy làm việc hiện bị từ chối vì key không có ở đó.
