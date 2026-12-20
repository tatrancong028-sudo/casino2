# CORE-T13 — Đặc tả Ví Xu Ảo & Sổ cái Double-Entry

Xu ảo là đơn vị duy nhất. Xu không đổi thành tiền thật. Không có nạp, rút, hay cổng thanh toán.

Ledger Service là nơi duy nhất đổi số dư. Game Worker gọi Ledger; worker không ghi bảng sổ cái.

Schema bảng: [`docs/erd.md`](erd.md), [`db/schema/001_core.sql`](../db/schema/001_core.sql).

## 1. Đơn vị và số dư người chơi

- Một xu là số nguyên. Mọi `amount` trên bút toán là `bigint` lớn hơn 0.
- Người chơi thấy hai số: **Available** (tiêu được) và **Locked** (đang giữ cho ván hoặc bàn).
- Tổng xu của người chơi = Available + Locked.
- Điểm VIP không nằm trong sổ cái xu. VIP thuộc CORE-05.

Wallet trên PostgreSQL là ảnh chụp để đọc nhanh. Mỗi lần đổi số dư, Ledger cập nhật ảnh chụp trong cùng transaction với bút toán.

## 2. Loại tài khoản

Hệ thống dùng bút toán kép. Mỗi tài khoản có số dư theo chiều chuẩn.

| Mã | Loại kế toán | Chủ | Số dư chuẩn | Ý nghĩa |
|---|---|---|---|---|
| `AVAILABLE` | Nợ phải trả người chơi | User | Có | Xu tiêu được |
| `LOCKED` | Nợ phải trả người chơi | User | Có | Xu đang giữ cho cược hoặc stack bàn |
| `FEE` | Doanh thu phí | Hệ thống | Có | Phí sàn, rake bàn |
| `JACKPOT` | Nợ quỹ hũ | Hệ thống, theo `pool_code` | Có | Quỹ hũ lũy tiến |
| `HOUSE` | Kết quả nhà cái | Hệ thống | Có | Đối ứng thắng thua game nhà cái |
| `ISSUANCE` | Nguồn phát hành xu | Hệ thống | Nợ | Xu đưa vào lưu thông từ thưởng |

`AVAILABLE`, `LOCKED`, `FEE`, `JACKPOT` là bốn loại tài khoản nghiệp vụ theo acceptance CORE-T13.

`HOUSE` và `ISSUANCE` là tài khoản đối ứng để mọi journal cân. Chúng không hiện trên ví người chơi.

Mỗi user có đúng một `AVAILABLE` và một `LOCKED`. Hệ thống có một `FEE`, một `HOUSE`, một `ISSUANCE`. Mỗi game có thể có một hoặc nhiều pool `JACKPOT`.

## 3. Quy tắc Nợ / Có

Quy ước:

- Tài khoản dư Có (`AVAILABLE`, `LOCKED`, `FEE`, `JACKPOT`, `HOUSE`): **Có làm tăng**, **Nợ làm giảm**.
- Tài khoản dư Nợ (`ISSUANCE`): **Nợ làm tăng**, **Có làm giảm**.

Bất biến mỗi journal:

1. Có ít nhất hai dòng.
2. Tổng số tiền dòng Nợ bằng tổng số tiền dòng Có.
3. Mọi số tiền là số nguyên dương.
4. Sau journal, Available và Locked của mọi user liên quan không âm.
5. Journal, dòng sổ, ảnh chụp wallet, và khóa idempotency commit cùng một transaction.

Khóa dòng: `SELECT ... FOR UPDATE` trên `ledger_accounts` và `wallets` của các user liên quan, theo thứ tự `account.id` tăng dần, để hai tab đặt cược không trừ cùng một số dư.

## 4. Mẫu hạch toán

Số trong ví dụ là xu nguyên.

### 4.1 GRANT — phát xu thưởng

Nguồn: tân thủ, điểm danh, nhiệm vụ, hoặc điều chỉnh phát hành do backoffice. Không có nguồn nạp tiền.

Cấp 1.000 xu:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `ISSUANCE` | 1.000 | |
| `AVAILABLE` (user) | | 1.000 |

Available tăng 1.000. Locked không đổi.

### 4.2 LOCK — giữ xu khi đặt cược

Đặt 200 xu:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `AVAILABLE` (user) | 200 | |
| `LOCKED` (user) | | 200 |

Tổng xu người chơi không đổi. Nếu Available nhỏ hơn 200, Ledger từ chối cả journal.

Buy-in Poker dùng cùng mẫu: xu chuyển từ Available sang Locked với `business_ref` của bàn.

### 4.3 REFUND — hoàn xu đã khóa

Hoàn 200 xu khi hủy cược, hòa cửa, cân cửa, hoặc hủy kỳ:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `LOCKED` (user) | 200 | |
| `AVAILABLE` (user) | | 200 |

Chỉ hoàn phần đang nằm ở Locked. Không hoàn quá số Locked hiện tại.

### 4.4 SETTLE_LOSS — thua, xu khóa về nhà cái

Thua 200 xu đã khóa:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `LOCKED` (user) | 200 | |
| `HOUSE` | | 200 |

Locked giảm 200. Available không tăng.

### 4.5 SETTLE_WIN — thắng, trả gốc và lãi

Cược 200, thắng tỷ lệ 1:1, lãi gộp 200, chưa trừ phí:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `LOCKED` (user) | 200 | |
| `HOUSE` | 200 | |
| `AVAILABLE` (user) | | 400 |

Người chơi nhận lại 400 vào Available. Nếu luật trả khác 1:1, số Có Available bằng gốc cộng lãi sau khi game đã làm tròn.

### 4.6 FEE — thu phí

Phí 8 xu trừ từ tiền thắng, trước khi cộng Available. Có thể gộp vào journal thắng hoặc ghi journal riêng cùng `business_ref`.

Ví dụ journal phí riêng sau khi đã tính lãi gộp:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `HOUSE` | 8 | |
| `FEE` | | 8 |

Rake PvP lấy từ pot đã khóa của người thua hoặc từ pot chung, tùy luật game. Mẫu chung:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `LOCKED` (nguồn pot) | phí | |
| `FEE` | | phí |

Phí chỉ ghi khi cấu hình game bật phí. Tắt phí thì không có journal `FEE`.

### 4.7 JACKPOT_CONTRIBUTE — trích quỹ hũ

Trích 4 xu vào pool `tai-xiu`:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `HOUSE` | 4 | |
| `JACKPOT` (`tai-xiu`) | | 4 |

### 4.8 JACKPOT_PAYOUT — nổ hũ

Trả 10.000 xu từ pool `tai-xiu` cho người thắng:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `JACKPOT` (`tai-xiu`) | 10.000 | |
| `AVAILABLE` (user) | | 10.000 |

Pool không được chi quá số dư Có hiện tại. Hai lần nổ cùng lúc phải khóa dòng tài khoản Jackpot.

### 4.9 PVP_TRANSFER — chuyển xu giữa người chơi

Người thua đã Lock 300. Người thắng nhận 300 vào Available, chưa trừ rake:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `LOCKED` (người thua) | 300 | |
| `AVAILABLE` (người thắng) | | 300 |

Không chuyển thẳng Available sang Available. Xu phải được Lock trước, rồi mới chuyển khi ván đóng.

### 4.10 ADMIN_ADJUST — điều chỉnh có audit

Backoffice không sửa cột số dư. Mọi điều chỉnh là journal `ADMIN_ADJUST` với lý do và người thực hiện trong `business_ref` / `actor`. Cộng xu dùng mẫu GRANT. Trừ xu:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| `AVAILABLE` (user) | số trừ | |
| `ISSUANCE` | | số trừ |

Trừ xu không được làm Available âm.

## 5. Luồng chơi

Thứ tự bắt buộc khi đặt cược:

1. Game Worker gửi `LOCK` kèm idempotency key.
2. Ledger Lock thành công thì worker mới nhận cược.
3. Hết ván, worker gửi một trong các lệnh: `REFUND`, `SETTLE_LOSS`, `SETTLE_WIN`, `PVP_TRANSFER`, kèm `FEE` và `JACKPOT_*` nếu luật game yêu cầu.
4. Worker phát `hand.settled` sau khi Ledger commit.

Một ván có thể cần nhiều journal. Mỗi journal có idempotency key riêng. Không gộp Lock của nhiều user vào một key.

Nếu server dừng sau Lock và trước settlement, xu vẫn nằm ở Locked. Job phục hồi đọc ván chưa đóng và gọi lại settlement với cùng key. Không tự chuyển Locked về Available khi chưa có kết quả ván, trừ lệnh `REFUND` hợp lệ.

## 6. Idempotency

Mọi lệnh đổi số dư bắt buộc có `idempotency_key`.

Dạng khóa:

```text
{nguồn}:{thao tác}:{mã nghiệp vụ}
```

Ví dụ:

- `account:grant:signup:{user_id}`
- `tai-xiu:lock:{hand_id}:{user_id}:{bet_seq}`
- `tai-xiu:settle:{hand_id}:{user_id}`
- `quest:claim:{user_id}:{quest_id}:{cycle}`

Luật:

| Tình huống | Xử lý |
|---|---|
| Key mới | Ghi journal, lưu key, trả kết quả mới |
| Key cũ, cùng `payload_hash` | Trả kết quả journal cũ, không ghi lần hai |
| Key cũ, khác `payload_hash` | Từ chối. Không ghi đè |
| Hai request cùng key chạy song song | Một request thắng unique `ledger_idempotency`. Request kia đọc lại và trả kết quả cũ |

`payload_hash` là SHA-256 của nội dung lệnh đã chuẩn hóa: thao tác, các tài khoản, số tiền, `business_ref`. Đổi số tiền trên cùng key bị từ chối.

Retry mạng an toàn. Worker gửi lại cùng key và cùng payload.

## 7. Những việc Ledger từ chối

- Số dư Available không đủ để Lock.
- Locked không đủ để Refund, Settle, hoặc chuyển PvP.
- Jackpot không đủ để trả.
- Journal lệch Nợ/Có.
- Thiếu idempotency key.
- Amount không nguyên hoặc không dương.
- User bị khóa tài khoản ở mức cấm chơi: từ chối Lock mới. Refund và settlement của ván đang mở vẫn chạy để đóng Locked.
- Mọi yêu cầu nạp tiền hoặc rút tiền.

## 8. Đối soát

Định kỳ, job CORE-T16 kiểm tra:

- Tổng Nợ bằng tổng Có trên toàn bộ `ledger_entries`.
- Available trên `wallets` bằng số dư tài khoản `AVAILABLE`.
- Locked trên `wallets` bằng số dư tài khoản `LOCKED`.
- Tổng xu lưu thông = tổng Available + tổng Locked + tổng Jackpot.
- Nếu Redis đang giữ cache `casino:wallet:{user_id}`, Available/Locked trên cache phải khớp ảnh chụp `wallets`.

Lệch thì job ghi log JSON `ledger.recon.mismatch` và `PUBLISH` channel Redis `casino:ledger:recon-alert`. Không tự sửa số dư ngoài một journal điều chỉnh có audit.

Job chạy trong process Ledger. `LEDGER_RECON_INTERVAL_MS` mặc định `60000`. Đặt `0` để tắt. `GET` hoặc `POST /internal/ledger/recon` chạy một lần và trả báo cáo.

## 9. Engine CORE-T14

Code nằm ở [`apps/ledger`](../apps/ledger). Lệnh `GRANT`, `LOCK`, `REFUND`/`UNLOCK`, `SETTLE_LOSS`, `SETTLE_WIN` chạy trong transaction PostgreSQL:

1. Bắt buộc `idempotency_key`.
2. `pg_advisory_xact_lock` theo key, rồi `SELECT ... FOR UPDATE` trên `ledger_accounts` (thứ tự `id`) và `wallets`.
3. Ghi journal, entries, ảnh chụp wallet, và `ledger_idempotency` cùng một commit.
4. Available và Locked không âm. Thiếu số dư thì từ chối cả journal.

Replay cùng key và cùng payload trả journal cũ. Cùng key khác payload bị từ chối.

Sau commit, Ledger ghi cache Redis `casino:wallet:{user_id}` nếu `REDIS_URL` có. Mất Redis không rollback journal.

## 10. Batch settlement CORE-T15

Game phiên đông người (Tài Xỉu, Xóc Đĩa, Lô Đề; Baccarat và Bầu Cua dùng cùng API) gọi `POST /internal/ledger/settle-batch`.

Mỗi phần tử là một journal `SETTLE_WIN`, `SETTLE_LOSS`, hoặc `REFUND` với idempotency key riêng. Không gộp nhiều user vào một key.

Trong một chunk (mặc định 100, tối đa 500; tối đa 2000 item / request):

1. Khóa advisory theo từng key, đọc replay hàng loạt.
2. `SELECT ... FOR UPDATE` mọi `ledger_accounts` liên quan theo `id`, rồi mọi `wallets` theo `user_id`.
3. Áp từng item trên số dư đã khóa, kể cả nhiều cửa của cùng một user.
4. Ghi journal, entries, cập nhật wallet, và idempotency bằng `UNNEST` (bulk insert/update) trong một commit.

Chunk đã commit được replay khi worker gửi lại cùng key. Chunk lỗi rollback cả chunk. Payload khác trên cùng key bị từ chối.

Mẫu key giữ mục 6, ví dụ `tai-xiu:settle:{hand_id}:{user_id}`.

## 11. Việc đặc tả này chưa làm

- Công thức phí và tỷ lệ từng game: task BA của từng game.
- UI ví: CORE-T18.
- FEE, JACKPOT, PVP_TRANSFER, ADMIN_ADJUST trên engine.
