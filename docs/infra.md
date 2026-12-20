# CORE-T04 — PostgreSQL, Redis, PgBouncer (Dev/Staging)

Môi trường dev và staging chạy PostgreSQL 16, Redis 7 và PgBouncer bằng Docker Compose. Xu ảo. Không có cổng thanh toán.

Redis ở task này là một node có persistence và Pub/Sub, đủ cho local và staging. Cụm Redis nhiều node chưa thuộc acceptance này.

## 1. Thành phần

| Dịch vụ | Image | Cổng host | Việc |
|---|---|---|---|
| PostgreSQL | `postgres:16-alpine` | `5432` | Kho bền: user, session, sổ cái |
| PgBouncer | `edoburu/pgbouncer:v1.25.2-p0` | `6432` | Connection pooling, `pool_mode=session` |
| Redis | `redis:7-alpine` | `6379` | Session nóng, Pub/Sub, cache. AOF + RDB |

App kết nối PostgreSQL qua PgBouncer (`DATABASE_URL`). Áp schema và lệnh quản trị đi thẳng Postgres (`DIRECT_DATABASE_URL`).

## 2. PostgreSQL

File tham chiếu: [`db/postgres/postgresql.conf`](../db/postgres/postgresql.conf). Compose truyền cùng giá trị bằng `-c`:

- `max_connections=100`
- `shared_buffers=128MB`
- `wal_level=replica`
- `password_encryption=scram-sha-256`
- volume `postgres_data` giữ data directory

`wal_level=replica` sẵn sàng replica đọc ở task sau. Task này chưa bật replica.

## 3. PgBouncer

File: [`db/pgbouncer/pgbouncer.ini`](../db/pgbouncer/pgbouncer.ini), [`db/pgbouncer/userlist.txt`](../db/pgbouncer/userlist.txt).

- `pool_mode = session` vì Ledger mở transaction, `SET search_path`, và `SELECT ... FOR UPDATE` trên một kết nối.
- `default_pool_size = 20`, `max_client_conn = 200`.
- Auth `scram-sha-256`, khớp PostgreSQL 16.
- `server_reset_query = DISCARD ALL`.

Mật khẩu local nằm ở `.env.example`. Không commit `.env`.

## 4. Redis persistence và Pub/Sub

File: [`db/redis/redis.conf`](../db/redis/redis.conf).

- AOF `appendonly yes`, `appendfsync everysec`
- RDB snapshot theo `save 900 1`, `save 300 10`, `save 60 10000`
- Volume `redis_data` mount `/data`

Pub/Sub dùng lệnh `PUBLISH` / `SUBSCRIBE`. Channel dự kiến:

| Channel | Việc |
|---|---|
| `ws:user:{user_id}` | Tin tới một user |
| `ws:table:{table_id}` | Tin một bàn |
| `ws:lobby` | Broadcast sảnh |
| `ws:server` | Broadcast toàn server |

Mất Redis thì mất cache và presence. Số dư phục hồi từ PostgreSQL.

## 5. Chạy local

```bash
cp .env.example .env
docker compose up -d postgres redis pgbouncer
npm run db:schema
```

Kiểm tra nhanh:

```bash
docker compose exec -T postgres psql -U casino -d casino -c "SHOW max_connections;"
docker compose exec -T pgbouncer psql -h 127.0.0.1 -p 5432 -U casino -d casino -c "SELECT 1;"
docker compose exec -T redis redis-cli CONFIG GET appendonly
docker compose exec -T redis redis-cli SET casino:infra ping
docker compose exec -T redis redis-cli GET casino:infra
```

Pub/Sub:

```bash
docker compose exec -T redis redis-cli SUBSCRIBE ws:lobby
# terminal khác:
docker compose exec -T redis redis-cli PUBLISH ws:lobby ping
```

`npm run db:schema` dùng container Postgres, không đi qua PgBouncer.

## 6. Staging

Cùng Compose file, cộng overlay [`docker-compose.staging.yml`](../docker-compose.staging.yml). Đổi mật khẩu trong `.env` trên máy staging. Không mở Postgres ra internet; app chỉ thấy cổng PgBouncer trong mạng nội bộ. TLS, CDN, WAF và backup: [`docs/staging.md`](staging.md).

## 7. Việc task này chưa làm

- Redis Cluster nhiều node.
- PostgreSQL replica.
- Message Queue (CORE-T05).
- Rate limit Redis (CORE-T08).
