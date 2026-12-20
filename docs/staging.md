# CORE-T52 — Staging, Production, SSL, CDN & WAF

Cấu hình trong repo cho môi trường staging và production. Task này không mua domain, không mua chứng chỉ, không tạo tài khoản cloud, và không triển khai lên máy chủ thật.

Acceptance: Cloudflare/WAF chống DDoS, CDN cho asset đồ họa/âm thanh game, backup DB tự động.

Xu ảo. Không có cổng thanh toán.

## 1. Thành phần trong repo

| Phần | File |
|---|---|
| Compose staging | [`docker-compose.staging.yml`](../docker-compose.staging.yml) |
| Compose production | [`docker-compose.prod.yml`](../docker-compose.prod.yml) |
| Biến mẫu | [`.env.staging.example`](../.env.staging.example), [`.env.production.example`](../.env.production.example) |
| TLS origin | [`infra/nginx`](../infra/nginx), [`infra/tls/README.md`](../infra/tls/README.md) |
| CDN cache | [`infra/cloudflare/cache-rules.json`](../infra/cloudflare/cache-rules.json) |
| WAF, rate limit, DDoS | [`infra/cloudflare`](../infra/cloudflare) |
| Backup PostgreSQL | [`ops/backup/pg-backup.sh`](../ops/backup/pg-backup.sh), service `db-backup` |

Hostname trong file mẫu là chỗ giữ chỗ: `staging.casino2.example`, `play.casino2.example`. Đổi khi đã có domain thật.

## 2. Staging và production

Cùng [`docker-compose.yml`](../docker-compose.yml) của CORE-T04, cộng overlay.

Staging:

```bash
cp .env.staging.example .env
# sửa mật khẩu và JWT_SECRET trên host
sh ops/tls/gen-origin-dev-cert.sh
docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d
```

Production:

```bash
cp .env.production.example .env
# sửa mật khẩu và JWT_SECRET trên host
# đặt Origin CA cert vào infra/tls/origin.pem và origin.key
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

Khác biệt:

| | Dev | Staging | Production |
|---|---|---|---|
| Postgres / Redis / PgBouncer host | mọi interface | `127.0.0.1` | `127.0.0.1` |
| TLS | không | origin proxy + cert local hoặc Origin CA | Origin CA, Full (strict) |
| Backup | không bắt buộc | `pg_dump` mỗi ngày, giữ 7 ngày | `pg_dump` mỗi ngày, giữ 30 ngày, WAL archive |
| Postgres | 100 kết nối, 128MB | như dev | 200 kết nối, 256MB |

App đi PgBouncer. Không mở Postgres ra internet.

`origin-proxy` phục vụ `/design/` và `/prototype/`, chuyển `/auth` và `/api/` sang `api-gateway:3000`, `/ws` sang `ws-gateway:3001`. Hai process app chưa nằm trong Compose của task này; nginx phân giải tên lúc có request.

## 3. TLS termination

Luồng:

1. Trình duyệt nói HTTPS với Cloudflare. Universal SSL do Cloudflare cấp khi zone đã active. Không mua chứng chỉ trong task này.
2. Cloudflare nói HTTPS với origin. Chế độ **Full (strict)**. Origin phải có chứng chỉ tin cậy: Cloudflare Origin CA (miễn phí trên dashboard khi đã có zone) hoặc chứng chỉ công cộng.
3. Nginx trên origin kết thúc TLS, cổng 443. HTTP cổng 80 chuyển sang HTTPS.
4. Nginx gọi app bằng HTTP trong mạng nội bộ.

Cấu hình zone nằm ở [`infra/cloudflare/ssl-tls.json`](../infra/cloudflare/ssl-tls.json):

- `ssl`: `strict`
- Always Use HTTPS
- TLS tối thiểu 1.2, bật TLS 1.3
- HSTS `max-age=31536000`

Nginx: [`infra/nginx/conf.d/casino.conf`](../infra/nginx/conf.d/casino.conf). Cert đọc từ `/etc/nginx/tls/origin.pem` và `origin.key`. Không commit hai file đó.

Local:

```bash
ORIGIN_HOSTNAME=staging.casino2.example sh ops/tls/gen-origin-dev-cert.sh
```

Cert tự ký chỉ dùng để kiểm tra Compose. Staging/production dùng Origin CA.

Nginx lấy IP khách từ `CF-Connecting-IP` và chỉ tin dải IP Cloudflare trong file cấu hình. Làm mới danh sách tại https://www.cloudflare.com/ips/ trước khi lên host thật.

## 4. CDN cho asset đồ họa và âm thanh

Cache rule: [`infra/cloudflare/cache-rules.json`](../infra/cloudflare/cache-rules.json).

Cache tại edge 30 ngày, trình duyệt 1 ngày, cho:

- ảnh và vector: `svg`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `avif`, `ico`
- font: `woff`, `woff2`, `ttf`, `otf`
- âm thanh game: `mp3`, `ogg`, `wav`, `webm`, `m4a`, `aac`
- `wasm`
- mọi path `/design/assets/` (bài, mascot)

Không cache:

- `/api/`, `/auth`, `/ws`, `/admin`, `/healthz`
- HTML và `/`

Origin gửi `Cache-Control: public, max-age=86400` cho cùng nhóm file tĩnh, `no-store` cho API/auth/ws. Rule Cloudflare ghi đè TTL edge.

Bật proxy DNS (orange cloud) thì CDN và WAF mới đi qua Cloudflare.

## 5. WAF và chống DDoS

Rule nằm trong repo, áp được sau khi có zone. Không cần tài khoản để review file.

| File | Việc |
|---|---|
| [`waf-custom-rules.json`](../infra/cloudflare/waf-custom-rules.json) | Chặn path traversal, `/.env`, scanner path, SQLi thô, User-Agent rỗng trên auth/API; challenge `cf.threat_score > 14` |
| [`rate-limit-rules.json`](../infra/cloudflare/rate-limit-rules.json) | Giới hạn POST login/register và `/api/` theo IP tại edge |
| [`managed-waf.json`](../infra/cloudflare/managed-waf.json) | Free Managed Ruleset `77454fe2d30c4220b5701f6fdfb893ba`; Pro trở lên thêm Managed `efb7b8c949ac4650a09736fc376e9aee` và OWASP `4814384a9e5d4991b9815dcfc25d2f1f` |
| [`ddos.json`](../infra/cloudflare/ddos.json) | HTTP DDoS luôn bật trên zone proxied; Bot Fight Mode; Under Attack Mode khi đang bị flood |

HTTP DDoS Attack Protection của Cloudflare luôn bật với zone đã proxy. Không tắt được; chỉ chỉnh action và sensitivity trên tài khoản.

Rate limit Cloudflare đứng trước rate limit Redis của CORE-T08.

Khi đã có zone và token (đặt trên máy operator, không commit):

1. SSL/TLS → Full (strict), Always Use HTTPS, min TLS 1.2.
2. Caching → Cache Rules: dán `cache-rules.json`.
3. Security → WAF → Custom rules: dán `waf-custom-rules.json`.
4. Security → WAF → Rate limiting: dán `rate-limit-rules.json`.
5. Security → WAF → Managed rules: deploy ruleset theo plan.
6. DNS: bản ghi staging/production để Proxied.

## 6. Backup DB tự động

Script [`ops/backup/pg-backup.sh`](../ops/backup/pg-backup.sh):

- `pg_dump` định dạng custom, nén
- kiểm tra bằng `pg_restore --list`
- ghi SHA-256 cạnh file dump
- xóa dump cũ hơn hạn giữ, vẫn giữ tối thiểu `BACKUP_KEEP_MIN` bản mới nhất
- production còn dọn WAL archive quá hạn

Compose service `db-backup` chạy script lúc start, rồi ngủ `BACKUP_INTERVAL_SECONDS` (mặc định 86400). Volume `postgres_backups`.

Chạy tay trên host có `pg_dump`:

```bash
PGHOST=127.0.0.1 PGUSER=casino PGDATABASE=casino BACKUP_DIR=./backups sh ops/backup/pg-backup.sh
```

Khôi phục (phá dữ liệu hiện tại, chỉ khi đã xác nhận):

```bash
CONFIRM_RESTORE=yes PGDATABASE=casino sh ops/backup/pg-restore.sh ./backups/casino-casino-YYYYMMDDTHHMMSSZ.dump
```

Cron mẫu: [`ops/backup/crontab.example`](../ops/backup/crontab.example).

Sao dump ra khỏi máy DB thuộc bước vận hành khi đã có host và kho lưu. Repo không gắn bucket cloud.

## 7. Việc cần tài khoản mà repo không có

Repo đã có cấu hình, rule, script, và tài liệu. Các bước sau cần tài khoản hoặc tài sản bên ngoài. Task này không làm các bước đó.

1. Domain thật cho staging và production. File đang dùng `*.casino2.example`.
2. Tài khoản Cloudflare và zone gắn domain đó.
3. Máy chủ staging và production (hoặc nhà cung cấp host).
4. Bản ghi DNS A/AAAA trỏ origin, bật Proxied.
5. Origin CA certificate trên dashboard Cloudflare, chép vào host `infra/tls/`.
6. Token API Cloudflare nếu áp rule bằng API thay vì dashboard. Token không nằm trong git.
7. Đổi mật khẩu Postgres, JWT secret trên từng host.
8. Chép backup ra khỏi máy database (ổ khác hoặc kho đối tượng). Task này không tạo bucket.
9. Bật Bot Fight Mode / Super Bot Fight Mode và xác nhận HTTP DDoS trên zone thật.
10. Process `api-gateway` và `ws-gateway` trên cùng mạng Compose khi đưa app lên origin.

## 8. Kiểm tra trong CI

`npm run lint` gồm `scripts/check-staging.mjs`: file bắt buộc, JSON, Compose overlay, `sh -n` script backup.

Job build chạy `docker compose config` cho overlay staging và production.

Job schema chạy `ops/backup/pg-backup.sh` trên PostgreSQL 16 rồi `pg_restore --list`.

## 9. Việc task này chưa làm

- Mua domain, chứng chỉ trả phí, hay dịch vụ cloud.
- Triển khai lên host thật.
- Redis Cluster, Postgres replica đọc.
- Đưa image app vào Compose.
