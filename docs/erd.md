# CORE-T02 — ERD cơ sở dữ liệu lõi

Schema PostgreSQL cho User, Wallet, Ledger, Session. File SQL: [`db/schema/001_core.sql`](../db/schema/001_core.sql).

Xu là đơn vị duy nhất. Schema không có bảng nạp tiền, rút tiền, hay thanh toán tiền thật.

Ledger Service là nơi duy nhất đổi số dư. Chi tiết hạch toán nằm ở [`docs/ledger-spec.md`](ledger-spec.md).

## 1. Phạm vi

Bảng lõi theo acceptance CORE-T02:

| Nhóm | Bảng |
|---|---|
| User | `users`, `user_credentials`, `user_oauth_identities`, `user_devices`, `login_history` |
| Session | `sessions` |
| Wallet | `wallets` |
| Ledger | `ledger_accounts`, `ledger_journals`, `ledger_entries`, `ledger_idempotency` |
| Lịch sử ván | `game_hands`, `hand_history` |

Redis vẫn giữ session nóng, rate limit, và cache số dư. PostgreSQL giữ bản bền. Mất Redis thì đọc lại từ các bảng này.

## 2. Sơ đồ quan hệ

```mermaid
erDiagram
  USERS ||--|| USER_CREDENTIALS : authenticates
  USERS ||--o{ USER_OAUTH_IDENTITIES : links
  USERS ||--o{ USER_DEVICES : owns
  USERS ||--o{ LOGIN_HISTORY : records
  USERS ||--o{ SESSIONS : opens
  USERS ||--|| WALLETS : snapshots
  USERS ||--o{ LEDGER_ACCOUNTS : holds
  USER_DEVICES ||--o{ SESSIONS : binds
  LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : posts
  LEDGER_JOURNALS ||--|{ LEDGER_ENTRIES : contains
  LEDGER_JOURNALS ||--|| LEDGER_IDEMPOTENCY : keyed
  GAME_HANDS ||--o{ HAND_HISTORY : includes
  USERS ||--o{ HAND_HISTORY : plays
  LEDGER_JOURNALS ||--o{ HAND_HISTORY : settles

  USERS {
    uuid id PK
    citext username UK
    citext email UK
    varchar phone UK
    user_status status
    boolean two_factor_enabled
  }

  USER_CREDENTIALS {
    uuid user_id PK
    text password_hash
    varchar password_algo
  }

  SESSIONS {
    uuid id PK
    uuid user_id FK
    char refresh_token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
  }

  WALLETS {
    uuid user_id PK
    bigint available_balance
    bigint locked_balance
    bigint version
  }

  LEDGER_ACCOUNTS {
    uuid id PK
    ledger_account_type account_type
    uuid owner_user_id FK
    varchar pool_code
  }

  LEDGER_JOURNALS {
    uuid id PK
    timestamptz created_at PK
    ledger_operation operation
    varchar business_ref
  }

  LEDGER_ENTRIES {
    uuid id PK
    timestamptz created_at PK
    uuid journal_id FK
    uuid account_id FK
    ledger_side side
    bigint amount
  }

  LEDGER_IDEMPOTENCY {
    varchar idempotency_key PK
    uuid journal_id FK
    char payload_hash
  }

  GAME_HANDS {
    uuid id PK
    timestamptz created_at PK
    varchar game_code
    hand_status status
  }

  HAND_HISTORY {
    uuid id PK
    timestamptz created_at PK
    uuid hand_id FK
    uuid user_id FK
    bigint stake_amount
    bigint payout_amount
  }
```

## 3. Chuẩn hóa

- Mật khẩu nằm ở `user_credentials`, tách khỏi hồ sơ `users`. Một user một hàng credential.
- OAuth là bảng riêng. Một user gắn được nhiều nhà cung cấp; cặp `(provider, provider_subject)` là duy nhất.
- Thiết bị nằm ở `user_devices`. Session trỏ `device_id`, không lặp fingerprint trên từng session.
- Session lưu `refresh_token_hash`, không lưu token thô.
- Mỗi user có đúng một `wallets`. Available và Locked trên wallet là ảnh chụp. Số dư chuẩn lấy từ tài khoản `AVAILABLE` và `LOCKED` trên sổ cái.
- Mỗi user có hai `ledger_accounts`: `AVAILABLE` và `LOCKED`. Tài khoản hệ thống `FEE`, `ISSUANCE`, `HOUSE` không gắn user. Mỗi quỹ hũ là một hàng `JACKPOT` với `pool_code`.
- Một nghiệp vụ xu là một `ledger_journals` và ít nhất hai `ledger_entries`. Tổng Nợ bằng tổng Có trong cùng journal.
- `ledger_idempotency` tách khỏi journal để khóa idempotency là duy nhất trên toàn hệ thống.
- `game_hands` giữ kết quả ván. `hand_history` giữ cược và trả xu của từng user trong ván đó.

Đơn vị xu là số nguyên `bigint`. Game tự làm tròn trước khi gọi Ledger. Ledger không nhận số lẻ.

## 4. Index

| Bảng | Index | Việc dùng |
|---|---|---|
| `users` | unique `username`, `email`, `phone` | Đăng nhập và chống trùng |
| `user_oauth_identities` | unique `(provider, provider_subject)`; `user_id` | Liên kết OAuth |
| `user_devices` | unique `(user_id, fingerprint_hash)` | Thiết bị tin cậy |
| `login_history` | `(user_id, created_at DESC)`, `(ip, created_at DESC)` | Hồ sơ và điều tra IP |
| `sessions` | unique `refresh_token_hash`; unique `user_id` khi `revoked_at IS NULL`; `expires_at` | Refresh token và single session |
| `ledger_accounts` | unique tài khoản player; unique tài khoản hệ thống; unique `pool_code` Jackpot | Tìm tài khoản khi hạch toán |
| `ledger_journals` | `(business_ref, created_at DESC)`, `(operation, created_at DESC)` | Tra soát theo ván hoặc lệnh |
| `ledger_entries` | `(account_id, created_at DESC)`, `(journal_id, created_at)` | Sao kê tài khoản và đọc journal |
| `ledger_idempotency` | PK `idempotency_key` | Chống ghi lặp |
| `game_hands` | `(game_code, created_at DESC)`, `(table_id, created_at DESC)` | Bảng cầu và lịch sử bàn |
| `hand_history` | `(user_id, created_at DESC)`, `(game_code, created_at DESC)`, `(hand_id, hand_created_at)` | Lịch sử cược cá nhân |

Index unique một session đang mở trên mỗi user khớp luật single session của HLD: đăng nhập mới thu hồi session cũ (`revoked_at`), rồi mới mở session mới.

## 5. Partition

Các bảng tăng nhanh chia theo tháng, khóa partition là `created_at`:

| Bảng | Lý do |
|---|---|
| `ledger_journals` | Giao dịch sổ cái |
| `ledger_entries` | Dòng Nợ/Có |
| `game_hands` | Kết quả ván |
| `hand_history` | Lịch sử ván theo user |
| `login_history` | Lịch sử đăng nhập, cùng kiểu tăng theo thời gian |

Cách làm:

1. `PARTITION BY RANGE (created_at)`.
2. Mỗi tháng một partition, ví dụ `ledger_entries_2026_12`.
3. Partition `DEFAULT` nhận dòng ngoài khoảng đã tạo, để insert không gãy khi job tạo tháng mới chậm.
4. Hàm `casino.ensure_month_partition` và `casino.ensure_core_partitions` tạo partition tháng.
5. Schema khởi tạo sẵn 6 tháng từ `2026-12`. Vận hành gọi lại hàm này trước khi sang tháng mới.
6. Khóa chính của bảng partition gồm `(id, created_at)`. Khóa ngoại từ bảng con tới journal hoặc hand cũng gồm `created_at` của hàng cha.

Bảng không partition: `users`, `sessions`, `wallets`, `ledger_accounts`, `ledger_idempotency`. Các bảng này nhỏ hơn hoặc cần unique toàn cục.

Khi đọc lịch sử theo user và khoảng thời gian, query phải có điều kiện `created_at` để PostgreSQL cắt partition.

## 6. Ràng buộc toàn vẹn

- `wallets.available_balance >= 0` và `wallets.locked_balance >= 0`.
- `ledger_entries.amount > 0`. Chiều Nợ/Có nằm ở cột `side`.
- Hình dạng `ledger_accounts` theo loại: player, hệ thống, hoặc Jackpot.
- `sessions.expires_at > created_at`.
- `hand_history` chỉ gắn journal khi cả `ledger_journal_id` và `ledger_journal_created_at` cùng có mặt.
- Xóa user không xóa sổ cái hay lịch sử ván (`ON DELETE RESTRICT` trên các FK đó). Session và credential đi theo user.

Cân bằng Nợ = Có và số dư không âm sau mỗi journal được Ledger kiểm tra trong transaction. Job đối soát CORE-T16 so lại wallet với sổ cái.

## 7. Áp schema

Môi trường local:

```bash
docker compose up -d postgres redis
docker compose exec -T postgres psql -U casino -d casino -v ON_ERROR_STOP=1 -f /schema/001_core.sql
```

Compose mount `db/schema` vào `/schema`. Image Postgres chưa tự chạy file này lúc khởi tạo, để schema được áp có chủ đích sau khi container healthy.

## 8. Việc ERD này chưa làm

- Cấu hình game động: [`db/schema/005_game_config.sql`](../db/schema/005_game_config.sql) (CORE-T45). Nhiệm vụ, VIP: CORE-05.

- RBAC và audit admin: [`db/schema/002_admin_rbac.sql`](../db/schema/002_admin_rbac.sql) (CORE-T43).
- Kỳ quay Lô Đề: [`db/schema/003_lotto_periods.sql`](../db/schema/003_lotto_periods.sql) (LD-T03). Vé chi tiết nhiều dòng cược: LD-T05.
- State Free Spins / Bonus Slot: [`db/schema/004_slot_free_spins.sql`](../db/schema/004_slot_free_spins.sql) (SL-T04). Redis giữ bản nóng cùng JSON.
- Engine ghi sổ: CORE-T14.
- Cụm PostgreSQL và Redis: CORE-T04.
