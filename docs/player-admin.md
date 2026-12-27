# CORE-T44 — API quản lý người chơi

Xu ảo. Không có nạp, rút, hay thanh toán tiền thật.

API này nằm trên process **backoffice**, cùng RBAC và audit của CORE-T43. Player API (`apps/api-gateway`) không mount `/admin`.

## Phụ thuộc trên nhánh này

- Base: CORE-T43, nhánh `cursor/p0-csprng-rbac-lode-50f6`.
- CORE-T14 (lock/settle engine, PR #5) **không** có trên base này. `apps/ledger` trên base chỉ là health stub.
- Điều chỉnh xu ghi journal `ADMIN_ADJUST` vào các bảng sổ cái đã có ở `db/schema/001_core.sql` (`ledger_journals`, `ledger_entries`, `ledger_idempotency`, `wallets`, `ledger_accounts`). Không tạo sổ cái thứ hai.

## Tra cứu

`GET /admin/players?id=` hoặc `username=` hoặc `ip=`

Ít nhất một tiêu chí. IP khớp `sessions.ip` hoặc `login_history.ip`.

`GET /admin/players/:id`

## Khóa / mở

`POST /admin/players/:id/lock` body `{ "reason": "..." }`

- `users.status` chuyển sang `locked`
- mọi session còn `revoked_at IS NULL` bị thu hồi, nên tài khoản khóa không giữ phiên sống

`POST /admin/players/:id/unlock` body `{ "reason": "..." }`

Mở khóa không phục hồi session cũ.

## Điều chỉnh xu

`POST /admin/players/:id/coins`

```json
{
  "direction": "credit",
  "amount": 100,
  "reason": "manual grant",
  "idempotencyKey": "admin:coins:{user}:{seq}",
  "currency": "xu"
}
```

- Chỉ xu ảo. `currency` khác `xu` bị từ chối.
- Bắt buộc idempotency key (body hoặc header `Idempotency-Key`).
- Cộng xu: Nợ `ISSUANCE`, Có `AVAILABLE`.
- Trừ xu: Nợ `AVAILABLE`, Có `ISSUANCE`. Available không được âm.
- Cùng key và cùng payload trả journal cũ, không ghi lần hai.

## Bộ lọc nâng cao

`GET /admin/players` vẫn bắt buộc `id`, `username`, hoặc `ip`. Có thể kèm:

- `status` — `active`, `locked`, hoặc `banned`
- `createdFrom`, `createdTo` — ISO date hoặc timestamp
- `minAvailable`, `maxAvailable` — số xu nguyên không âm

## Sổ cái

`GET /admin/players/:id/ledger`

Đọc journal có bút toán trên tài khoản `AVAILABLE` / `LOCKED` của người chơi. Nếu chưa có journal, trả `journals: []` và ghi chú. Đơn vị `xu`.

## Lịch sử ván

`GET /admin/players/:id/history`

Đọc `hand_history` join `game_hands`. Nếu chưa có ván, trả `rounds: []` và ghi chú. Không bịa ván.

## Quyền

| Vai | Tra cứu / lịch sử | Khóa / mở | Điều chỉnh xu |
|---|---|---|---|
| `SUPER_ADMIN` | có | có | có |
| `CSKH` | có | có | không |
| `RISK_ANALYST` | có | không | không |
| `OPERATOR` | có | không | không |

Mọi mutation ghi `admin_audit_log` với `before_value` và `after_value`.

Xác thực tạm thời giống CORE-T43: `Authorization: Bearer $ADMIN_INTERNAL_TOKEN` và `X-Admin-User-Id`. JWT CORE-T06 chưa có trên base này.
