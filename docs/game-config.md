# CORE-T45 — API cấu hình game động

Xu ảo. Hạn mức và phí tính bằng xu. Không có tiền thật.

API nằm trên process **backoffice**, cùng RBAC và audit của CORE-T43. Player API (`apps/api-gateway`) không mount `/admin`.

Mỗi lần đổi cấu hình tạo một phiên bản trên PostgreSQL. Redis chỉ nhận bản đã **hot-reload**. Trước bước đó admin xem lại phiên bản và rollback được. Game worker đọc cache Redis và subscribe kênh reload, không cần restart process.

Schema: [`db/schema/004_game_config.sql`](../db/schema/004_game_config.sql), tỷ lệ thưởng [`db/schema/005_game_payout.sql`](../db/schema/005_game_payout.sql). UI: [`docs/backoffice-games.md`](backoffice-games.md).

## Trường cấu hình từng game

Chín game: `tai-xiu`, `slot`, `baccarat`, `poker`, `tien-len`, `ba-cay`, `xoc-dia`, `lo-de`, `bau-cua`.

| Trường | Ý nghĩa |
|---|---|
| `enabled` | Bật / tắt game |
| `maintenance` | Bảo trì |
| `limits.minStakeXu` / `limits.maxStakeXu` | Hạn mức cược xu |
| `fees.feeBps` | Phí / rake theo basis point trên xu cược |
| `payouts.rewardBps` | Tỷ lệ thưởng theo basis point. 10000 = 1:1. CORE-T49 |

## Luồng

1. `PATCH` ghi phiên bản `pending` vào PostgreSQL. Redis và game worker giữ bản đã publish.
2. `GET .../versions` xem lại.
3. `POST .../rollback` hủy bản pending, hoặc tạo pending mới từ một phiên bản cũ. Redis chưa đổi.
4. `POST .../reload` copy bản pending (hoặc bản published nếu không có pending) lên Redis key `game:config:{code}` và publish `game:config:reload`.

## API nội bộ

`GET /admin/games`

`GET /admin/games/:code`

`PATCH /admin/games/:code`

```json
{
  "enabled": false,
  "maintenance": true,
  "limits": { "minStakeXu": 10, "maxStakeXu": 50000 },
  "fees": { "feeBps": 250 },
  "payouts": { "rewardBps": 10000 }
}
```

`GET /admin/games/:code/versions`

`GET /admin/games/:code/versions/:version`

`POST /admin/games/:code/rollback` body `{ "reason": "..." }` hoặc `{ "version": 1 }`

`POST /admin/games/:code/reload`

## Quyền

| Vai | Đọc | Ghi / rollback / reload |
|---|---|---|
| `SUPER_ADMIN` | có | có |
| `OPERATOR` | có | có |
| `CSKH` | có | không |
| `RISK_ANALYST` | có | không |

Mọi mutation ghi `admin_audit_log` với `before_value` và `after_value`. Request bị từ chối quyền không ghi phiên bản và không ghi audit.

Xác thực tạm thời giống CORE-T43: `Authorization: Bearer $ADMIN_INTERNAL_TOKEN` và `X-Admin-User-Id`.

Cần `DATABASE_URL` và `REDIS_URL`.
