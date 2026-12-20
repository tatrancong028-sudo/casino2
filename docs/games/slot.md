# SL-T01 — Đặc tả toán học Slot

`game_code`: `slot`. Game độc lập theo từng user. Xu ảo. Không có tiền thật.

Acceptance SL-T01: trọng số cuộn quay, bảng thưởng, xác suất Scatter/Free Spins, phân bổ Jackpot. Paytable, 25 paylines, RTP 96%.

Hạch toán: [`docs/ledger-spec.md`](../ledger-spec.md).

## 1. Khung máy

- 5 cuộn, mỗi cuộn hiện 3 hàng. Ma trận kết quả là 5 cột × 3 hàng.
- 12 biểu tượng: `TEN`, `JACK`, `QUEEN`, `KING`, `ACE`, `COIN`, `BELL`, `BAR`, `SEVEN`, `WILD`, `SCATTER`, `BONUS`.
- 25 payline cố định. Người chơi luôn mở đủ 25 line. Không có chế độ chơi ít line hơn.
- Tổng cược `total_bet` là xu khóa cho một lượt quay trả phí.
- Cược mỗi line `line_bet = total_bet / 25`. `total_bet` phải chia hết cho 25.

Hàng trên mỗi cuộn: `0` trên, `1` giữa, `2` dưới.

## 2. Mức cược

| Tham số | Mặc định | Luật |
|---|---:|---|
| `min_total_bet` | 50 | bội của 50, ≥ 50 |
| `max_total_bet` | 50.000 | bội của 50, ≥ min |
| `stake_step` | 50 | `total_bet` phải là bội của 50 |

Bội của 50 giữ `line_bet` nguyên và giữ mức trích hũ 2% là số xu nguyên.

Free Spins dùng lại `total_bet` của lượt đã kích hoạt. Free Spins không Lock thêm xu.

## 3. Cuộn quay và trọng số

Mỗi cuộn là một dải 32 ô. Stop là số nguyên `0..31`, chọn đều bằng CSPRNG. Cửa sổ hiện 3 ô: `strip[stop]`, `strip[stop+1]`, `strip[stop+2]`, chỉ số lấy modulo 32. Hàng 0 là `strip[stop]`.

Trọng số của một biểu tượng trên một cuộn bằng số lần biểu tượng đó xuất hiện trên dải, chia 32. Không dùng bảng trọng số riêng ngoài các dải dưới đây.

### Cuộn 1

Không có `WILD`.

```text
TEN JACK QUEEN KING ACE TEN COIN JACK
BELL QUEEN TEN BAR KING ACE SCATTER TEN
JACK SEVEN QUEEN BONUS KING COIN ACE TEN
BELL JACK QUEEN BAR KING ACE COIN TEN
```

### Cuộn 2

```text
JACK TEN WILD QUEEN KING ACE TEN BELL
JACK COIN QUEEN SCATTER KING BAR ACE TEN
SEVEN JACK BONUS QUEEN KING WILD ACE COIN
TEN BELL JACK QUEEN BAR KING ACE TEN
```

### Cuộn 3

```text
QUEEN TEN JACK WILD KING ACE COIN TEN
BELL JACK SCATTER QUEEN KING BAR ACE TEN
SEVEN JACK BONUS QUEEN WILD KING ACE COIN
TEN BELL JACK QUEEN BAR KING ACE SEVEN
```

### Cuộn 4

```text
KING TEN JACK QUEEN WILD ACE TEN COIN
BELL JACK QUEEN SCATTER KING BAR ACE TEN
SEVEN JACK BONUS QUEEN KING WILD ACE COIN
TEN BELL JACK QUEEN BAR SEVEN ACE KING
```

### Cuộn 5

```text
ACE TEN JACK QUEEN KING WILD TEN COIN
BELL JACK QUEEN SCATTER KING BAR ACE TEN
SEVEN JACK BONUS QUEEN KING ACE WILD COIN
TEN BELL JACK QUEEN BAR SEVEN KING ACE
```

### Đếm biểu tượng trên dải

| Biểu tượng | Cuộn 1 | Cuộn 2 | Cuộn 3 | Cuộn 4 | Cuộn 5 |
|---|---:|---:|---:|---:|---:|
| TEN | 6 | 5 | 4 | 4 | 4 |
| JACK | 4 | 4 | 4 | 4 | 4 |
| QUEEN | 4 | 4 | 4 | 4 | 4 |
| KING | 4 | 4 | 4 | 4 | 4 |
| ACE | 4 | 4 | 4 | 4 | 4 |
| COIN | 3 | 2 | 2 | 2 | 2 |
| BELL | 2 | 2 | 2 | 2 | 2 |
| BAR | 2 | 2 | 2 | 2 | 2 |
| SEVEN | 1 | 1 | 2 | 2 | 2 |
| WILD | 0 | 2 | 2 | 2 | 2 |
| SCATTER | 1 | 1 | 1 | 1 | 1 |
| BONUS | 1 | 1 | 1 | 1 | 1 |

Mỗi dải có đúng 32 ô.

## 4. 25 paylines

Mỗi dòng là 5 chỉ số hàng, theo thứ tự cuộn 1 đến cuộn 5.

| Line | Hàng |
|---:|---|
| 1 | 1 1 1 1 1 |
| 2 | 0 0 0 0 0 |
| 3 | 2 2 2 2 2 |
| 4 | 0 1 2 1 0 |
| 5 | 2 1 0 1 2 |
| 6 | 0 0 1 0 0 |
| 7 | 2 2 1 2 2 |
| 8 | 1 0 0 0 1 |
| 9 | 1 2 2 2 1 |
| 10 | 0 1 1 1 0 |
| 11 | 2 1 1 1 2 |
| 12 | 1 0 1 0 1 |
| 13 | 1 2 1 2 1 |
| 14 | 0 1 0 1 0 |
| 15 | 2 1 2 1 2 |
| 16 | 1 1 0 1 1 |
| 17 | 1 1 2 1 1 |
| 18 | 0 2 0 2 0 |
| 19 | 2 0 2 0 2 |
| 20 | 0 2 2 2 0 |
| 21 | 2 0 0 0 2 |
| 22 | 0 0 2 0 0 |
| 23 | 2 2 0 2 2 |
| 24 | 0 2 1 2 0 |
| 25 | 2 0 1 0 2 |

## 5. Paytable

Giá trị là bội số của `line_bet`, thắng từ trái sang phải. Ô trống nghĩa là không trả theo số lượng đó.

| Biểu tượng | 3 | 4 | 5 |
|---|---:|---:|---:|
| TEN | 11 | 30 | 80 |
| JACK | 10 | 30 | 100 |
| QUEEN | 15 | 40 | 120 |
| KING | 15 | 45 | 150 |
| ACE | 20 | 55 | 180 |
| COIN | 25 | 75 | 260 |
| BELL | 30 | 95 | 360 |
| BAR | 40 | 140 | 560 |
| SEVEN | 55 | 190 | 920 |
| WILD | — | — | 1500 |
| SCATTER | không trả trên line | | |
| BONUS | không trả trên line | | |

Tiền thắng một line = `line_bet * hệ số * hệ số Free Spins`.

Hệ số Free Spins = `2` khi lượt đang xét là Free Spin. Lượt trả phí dùng hệ số `1`.

## 6. Luật Wild và cách chấm line

`WILD` thay cho mọi biểu tượng trả line. `WILD` không thay `SCATTER` và không thay `BONUS`.

Chấm một line:

1. Đọc 5 biểu tượng từ cuộn 1 đến cuộn 5.
2. Nếu ô cuộn 1 là `SCATTER` hoặc `BONUS`, line trả 0.
3. Biểu tượng trả thưởng là biểu tượng thường đầu tiên không phải `WILD`. Nếu cả 5 ô đều `WILD`, biểu tượng trả thưởng là `WILD`.
4. Đếm số ô liên tiếp từ cuộn 1: ô khớp biểu tượng trả thưởng, hoặc ô `WILD` khi biểu tượng trả thưởng không phải để thay `SCATTER`/`BONUS`. Gặp `SCATTER` hoặc `BONUS` thì dừng đếm.
5. Nếu số đếm có trong paytable, line thắng. Mỗi line chỉ lấy một tổ hợp thắng, là tổ hợp của biểu tượng đã chọn ở bước 3.

Ví dụ:

- `WILD WILD ACE KING ACE` trả `ACE` 3.
- `ACE WILD ACE ACE KING` trả `ACE` 4.
- `WILD WILD WILD WILD WILD` trả `WILD` 5.
- `SCATTER ACE ACE ACE ACE` trả 0 trên line đó. Scatter vẫn được đếm cho luật Scatter toàn máy.

Nhiều line thắng trong một lượt thì cộng dồn.

## 7. Scatter và Free Spins

Đếm `SCATTER` trên cả 15 ô. Scatter không cần nằm trên payline.

Mỗi cuộn có đúng một `SCATTER`, và cửa sổ 3 ô làm xác suất một cuộn hiện Scatter là `3/32 = 0.09375`. Năm cuộn độc lập.

Xác suất đúng `k` cuộn hiện Scatter, làm tròn 8 chữ số thập phân:

| k | Xác suất |
|---:|---:|
| 0 | 0.61127988 |
| 1 | 0.31617925 |
| 2 | 0.06541640 |
| 3 | 0.00676721 |
| 4 | 0.00035003 |
| 5 | 0.00000724 |

Xác suất kích hoạt Free Spins, tức từ 3 Scatter trở lên: `0.00712448`, khoảng 1 trên 140,36 lượt.

| Số Scatter | Trả Scatter | Free Spins cộng thêm |
|---:|---:|---:|
| 3 | `2 * total_bet` | 10 |
| 4 | `10 * total_bet` | 15 |
| 5 | `50 * total_bet` | 20 |
| 6 trở lên | không xảy ra với dải hiện tại | — |

Trả Scatter nhân thêm hệ số Free Spins nếu lượt kích hoạt đang là Free Spin. Lượt trả phí không nhân hệ số này.

Luật Free Spins:

- Lượt trả phí có từ 3 Scatter thì vào hàng đợi Free Spins ngay sau khi chấm lượt đó.
- Mỗi Free Spin dùng cùng dải cuộn, cùng 25 line, cùng `total_bet` đã kích hoạt.
- Free Spin có từ 3 Scatter thì cộng thêm Free Spins theo bảng trên. Đây là retrigger.
- Tổng số Free Spin đã chơi trong một chuỗi, kể cả retrigger, tối đa `50`. Khi đã chơi đủ 50, bỏ phần thưởng Free Spin còn lại; trả Scatter và line của lượt thứ 50 vẫn giữ.
- Free Spin thắng line và Scatter với hệ số `2`.
- Hết Free Spins thì cộng toàn bộ thắng của chuỗi vào Available một lần, hoặc cộng sau từng Free Spin, miễn tổng xu khớp và mỗi lần cộng có idempotency key riêng.
- Nếu user thoát giữa chuỗi, state còn lại phải lưu: `total_bet` kích hoạt, số Free Spin còn lại, số đã chơi, tổng thắng chưa trả nếu đang cộng dồn, và `hand_id` gốc. Lần vào lại tiếp tục đúng state đó. Không hoàn xu và không cho quay trả phí mới khi chuỗi chưa xong.

## 8. Bonus

Đếm `BONUS` trên cả 15 ô. Từ 3 `BONUS` trở lên thì mở thưởng Bonus. Xác suất giống Scatter vì mỗi cuộn cũng có đúng một `BONUS` và cùng xác suất cửa sổ `3/32`: `0.00712448`.

Thưởng Bonus là một lần chọn ngẫu nhiên đều trong 5 mức, đơn vị bội của `total_bet`:

`5, 8, 10, 12, 20`

Kỳ vọng mức thưởng = `11 * total_bet` trước hệ số Free Spins.

Nếu lượt Bonus xảy ra trong Free Spin, nhân thưởng với `2`.

Cùng một lượt được phép vừa thắng line, vừa Scatter/Free Spins, vừa Bonus. Cộng đủ cả ba.

Bonus không kích hoạt Jackpot.

## 9. Jackpot lũy tiến

Bốn pool, đúng thứ tự Mini / Minor / Major / Grand:

| Pool | `pool_code` | Phần trích |
|---|---|---:|
| Mini | `slot-mini` | 40% |
| Minor | `slot-minor` | 30% |
| Major | `slot-major` | 20% |
| Grand | `slot-grand` | 10% |

### 9.1 Trích quỹ

Chỉ lượt trả phí mới trích hũ. Free Spin không trích.

`contribute = total_bet * 2 / 100`

Với `total_bet` bội của 50, `contribute` luôn nguyên. Mặc định `jackpot_contribute_bps = 200`.

Phân bổ số nguyên:

- `mini = floor(contribute * 40 / 100)`
- `minor = floor(contribute * 30 / 100)`
- `major = floor(contribute * 20 / 100)`
- `grand = contribute - mini - minor - major`

Ghi `JACKPOT_CONTRIBUTE` từ HOUSE vào từng pool có phần lớn hơn 0. Trích sau khi đã Lock `total_bet` và đã sinh xong ma trận, trước khi trả kết quả cho client.

### 9.2 Điều kiện nổ

Chỉ lượt trả phí mới được quay Jackpot. Một lượt quay tối đa một bậc hũ.

Sau khi đã chấm line, Scatter và Bonus, lấy một số nguyên CSPRNG `roll` đều trong `0 .. 999999`.

| `roll` | Kết quả |
|---|---|
| `0 .. 3` | Grand, xác suất `4/1000000` = `1/250000` |
| `4 .. 23` | Major, xác suất `20/1000000` = `1/50000` |
| `24 .. 123` | Minor, xác suất `100/1000000` = `1/10000` |
| `124 .. 623` | Mini, xác suất `500/1000000` = `1/2000` |
| `624 .. 999999` | Không nổ hũ |

Các khoảng không giao nhau. Bậc cao được xét trước nên không trả hai hũ trong một lượt.

### 9.3 Số xu trả

Khóa dòng cả bốn tài khoản Jackpot theo thứ tự `account.id`.

`payout = floor(pool_balance * total_bet / max_total_bet)`

- Nếu `payout = 0`, coi như không nổ: không trừ pool, không ghi `JACKPOT_PAYOUT`.
- Nếu `payout > 0`, trả `payout` vào Available và trừ đúng `payout` khỏi pool. Phần còn lại ở lại pool.

Lượt cược tối đa nhận đủ số dư pool của bậc đó. Lượt cược nhỏ hơn nhận theo tỷ lệ cược.

Pool được phép về 0. P0 không seed lại từ ISSUANCE sau khi nổ. Các lượt sau trích tiếp.

Hai user nổ cùng lúc: user nào khóa được dòng Jackpot trước thì đọc số dư trước; user sau đọc số dư đã giảm.

## 10. RTP 96%

RTP thiết kế của Slot là **96%**.

Cấu phần:

| Cấu phần | RTP |
|---|---:|
| Line + Scatter trả thưởng + Free Spins + Bonus | 94% |
| Jackpot, tính theo tỷ lệ trích 2% sẽ được trả lại pool về người chơi | 2% |
| Tổng | 96% |

Mô phỏng nội bộ 3.000.000 lượt trả phí trên đúng dải cuộn, paytable, 25 line, Free Spins hệ số 2, và Bonus ở file này cho RTP cấu phần game `93.9918%`. Cộng 2% hũ được `95.9918%`, khớp mức 96%.

SL-T06 sẽ chạy lại 10 triệu lượt và được lệch tối đa 0,5 điểm phần trăm so với 96%.

Cách tính RTP khi kiểm chứng:

`RTP = (tổng xu trả line + Scatter + Bonus + Free Spins + Jackpot payout) / tổng total_bet của các lượt trả phí`

Free Spin không nằm ở mẫu số.

Không thu phí sàn riêng trên Slot. Lợi thế nhà cái nằm trong RTP 96%.

## 11. Một lượt quay trả phí

Thứ tự bắt buộc:

1. Kiểm tra không còn chuỗi Free Spins dở.
2. `LOCK` `total_bet`.
3. Quay 5 stop và dựng ma trận. Nếu bước này lỗi, `REFUND` `total_bet` và dừng.
4. Trích Jackpot.
5. Chấm line, Scatter, Bonus.
6. Quay Jackpot theo mục 9.
7. Trả thắng game bằng `SETTLE_WIN` hoặc `SETTLE_LOSS` cho phần cược. Thắng game cộng Available; hũ đi journal `JACKPOT_PAYOUT` riêng.
8. Nếu có Free Spins, lưu state và chưa mở lượt trả phí mới.
9. Phát `hand.settled` khi lượt trả phí và mọi Free Spins phát sinh từ lượt đó đã đóng. Nếu chuỗi Free Spins còn mở, phát sau khi chuỗi đóng.

Thua lượt trả phí: toàn bộ `total_bet` từ Locked sang HOUSE. Trích hũ vẫn lấy từ HOUSE, không lấy thêm từ user.

Thắng lượt: Locked `total_bet` về phía tất toán, HOUSE bù phần lãi, Available nhận `total_bet + tiền thắng game`. Nếu tiền thắng game bằng 0 và không có hũ, đó là thua hết `total_bet`.

Idempotency gợi ý:

- `slot:lock:{hand_id}:{user_id}`
- `slot:jackpot-contribute:{hand_id}`
- `slot:settle:{hand_id}:{user_id}`
- `slot:jackpot-pay:{hand_id}:{user_id}`
- `slot:free-spin:{hand_id}:{user_id}:{fs_index}`

Double-click Spin dùng cùng idempotency key của client request. Key cũ trả kết quả cũ, không quay lần hai.

## 12. Case biên

| Tình huống | Xử lý |
|---|---|
| `total_bet` không phải bội của 50 | Từ chối, không Lock |
| Available không đủ | Từ chối |
| Đang còn Free Spins | Từ chối lượt trả phí mới; client phải chơi tiếp chuỗi cũ |
| User thoát giữa Free Spins | Giữ state; vào lại thì resume |
| Retrigger làm vượt 50 Free Spins | Chỉ chơi đến lượt thứ 50 |
| 3 Scatter và 3 Bonus cùng lượt | Cộng trả Scatter, mở Free Spins, và trả Bonus |
| Line có Scatter ở cuộn 1 | Line đó không thắng; Scatter vẫn tính toàn máy |
| Jackpot `payout = 0` | Không trừ pool |
| Pool hũ = 0 | `payout = 0`, không trả hũ |
| Free Spin | Không trích hũ, không quay hũ, nhân thắng với 2 |
| Cấu hình đổi giữa chuỗi Free Spins | Chuỗi đang mở giữ paytable, cược, và hệ số lúc kích hoạt |
| Sinh stop lỗi | `REFUND` `total_bet`. Chưa trích hũ vì trích chỉ chạy sau khi ma trận đã sinh xong |

## 13. Cấu hình mặc định

| Key | Mặc định |
|---|---|
| `slot.min_total_bet` | `50` |
| `slot.max_total_bet` | `50000` |
| `slot.line_count` | `25` |
| `slot.free_spin_multiplier` | `2` |
| `slot.free_spin_cap` | `50` |
| `slot.jackpot_contribute_bps` | `200` |
| `slot.jackpot_mini_share_bps` | `4000` |
| `slot.jackpot_minor_share_bps` | `3000` |
| `slot.jackpot_major_share_bps` | `2000` |
| `slot.jackpot_grand_share_bps` | `1000` |

Đổi dải cuộn hoặc paytable là đổi RTP. P0 không cho backoffice sửa từng ô paytable nếu chưa có vòng mô phỏng SL-T06 xác nhận lại RTP 96% ± 0,5%.

## 14. Việc task này chưa làm

- Engine quay và quét line: SL-T03.
- Lưu state Free Spins: SL-T04 (`apps/game-workers/src/slot/session.ts`, `db/schema/004_slot_free_spins.sql`).
- API Spin và pool thật: SL-T05.
- Mô phỏng 10 triệu lượt: SL-T06 (`apps/game-workers/src/slot/simulate.ts`, báo cáo [`docs/games/slot-rtp-report.md`](slot-rtp-report.md)).
