# TX-T01 — Đặc tả luật Tài Xỉu

`game_code`: `tai-xiu`. Game phiên nhà cái. Xu ảo. Không có tiền thật.

Acceptance TX-T01: phiên 60s, điều kiện Bão nổ hũ, thứ tự hoàn xu cân cửa, phí sàn.

Hạch toán: [`docs/ledger-spec.md`](../ledger-spec.md).

## 1. Kết quả

Mỗi phiên lắc 3 xúc xắc độc lập. Mỗi viên ra mặt nguyên từ 1 đến 6, xác suất đều `1/6`.

Gọi `d1`, `d2`, `d3` và `sum = d1 + d2 + d3`. `sum` nằm trong 3..18.

**Bão** khi `d1 = d2 = d3`. Có đúng 6 bộ Bão: `1-1-1`, `2-2-2`, `3-3-3`, `4-4-4`, `5-5-5`, `6-6-6`.

Cửa kết quả của phiên:

| Điều kiện | Kết quả phiên |
|---|---|
| Bão | `BAO` |
| Không Bão và `sum` từ 4 đến 10 | `XIU` |
| Không Bão và `sum` từ 11 đến 17 | `TAI` |

Bão thắng kết quả phiên kể cả khi tổng nằm trong khoảng Xỉu hoặc Tài. `1-1-1` và `6-6-6` cũng là Bão. Không có phiên hòa giữa Tài và Xỉu.

## 2. Cửa cược

Người chơi chỉ đặt một trong hai cửa mỗi phiên:

| Mã cửa | Tên | Thắng khi |
|---|---|---|
| `TAI` | Tài | Kết quả phiên là `TAI` |
| `XIU` | Xỉu | Kết quả phiên là `XIU` |

Không có cửa cược Bão. Khi ra Bão, mọi cược `TAI` và `XIU` đã được nhận sau cân cửa đều thua.

Cùng một user trong một phiên:

- Được cộng thêm xu vào đúng cửa đã đặt.
- Bị từ chối nếu đặt cửa đối diện khi đã có cược cửa kia còn hiệu lực.
- Không được tự hủy cược đã Lock. Hoàn xu chỉ xảy ra khi cân cửa hoặc khi phiên bị hủy.

## 3. Phiên 60 giây

Một phiên dài đúng 60.000 ms theo đồng hồ server. Phiên sau mở ngay khi phiên trước hết 60.000 ms.

| Pha | Mốc trong phiên | Thời lượng | Việc được làm |
|---|---|---|---|
| `BETTING` | 0 đến trước 45.000 ms | 45s | Nhận cược |
| `BALANCING` | 45.000 đến trước 50.000 ms | 5s | Khóa cược, cân cửa, hoàn xu dư |
| `REVEAL` | 50.000 đến trước 60.000 ms | 10s | Mở xúc xắc, trả thưởng, chia hũ nếu Bão |

Luật đồng hồ:

- Lệnh cược chỉ được nhận khi server đang ở `BETTING` và `LOCK` commit trước mốc 45.000 ms.
- `LOCK` commit từ mốc 45.000 ms trở đi bị từ chối. Nếu xu đã Lock vì race, worker gọi `REFUND` ngay với cùng số xu, không đưa cược vào bàn.
- Trong `BALANCING` và `REVEAL`, mọi lệnh đặt cược bị từ chối.
- Kết quả 3 xúc xắc được sinh và cam kết hash lúc mở phiên, trước khi nhận cược. Mặt xúc xắc chỉ công bố khi vào `REVEAL`. Cân cửa không được đổi kết quả.

`round_no` tăng 1 mỗi phiên trên cùng bàn. Phiên bị hủy vẫn giữ `round_no` đã cấp; phiên sau dùng số kế tiếp.

## 4. Hạn mức cược

Mặc định P0, đơn vị xu:

| Tham số | Mặc định | Khoảng cấu hình |
|---|---:|---|
| `min_bet` | 10 | số nguyên ≥ 1 |
| `max_bet_per_user_per_hand` | 100.000 | ≥ `min_bet` |
| `stake_step` | 10 | ước của mọi mức cược |

Mỗi lệnh cược phải ≥ `min_bet`, là bội của `stake_step`, và không làm tổng cược của user trong phiên vượt `max_bet_per_user_per_hand`.

Tổng hai cửa của cả bàn không có trần riêng ở P0. Rủi ro bàn được cân bằng bằng luật cân cửa ở mục 5.

## 5. Cân cửa và thứ tự hoàn xu

Cân cửa chạy một lần, ở đầu pha `BALANCING`, sau khi đóng nhận cược.

Gọi:

- `tai_total` = tổng xu cược `TAI` đã Lock thành công trong phiên
- `xiu_total` = tổng xu cược `XIU` đã Lock thành công trong phiên
- `matched = min(tai_total, xiu_total)`

Nếu `tai_total = xiu_total`, không hoàn xu.

Nếu lệch, cửa nặng là cửa có tổng lớn hơn. Phần dư `excess = abs(tai_total - xiu_total)` được hoàn cho các cược trên cửa nặng.

Thứ tự bắt buộc là **FIFO theo lúc nhận cược**:

1. Xếp mọi lệnh cược đã nhận của cửa nặng theo `bet_seq` tăng dần. `bet_seq` là số thứ tự Lock thành công trên bàn, bắt đầu từ 1, dùng chung cho cả hai cửa.
2. Giữ nguyên các lệnh từ đầu hàng cho đến khi tổng xu giữ lại trên cửa nặng bằng `matched`.
3. Lệnh làm tổng vượt `matched` được giữ một phần và hoàn phần còn lại.
4. Mọi lệnh đứng sau lệnh đó trên cửa nặng được hoàn toàn bộ.

Cược cửa nhẹ được giữ nguyên. Cược được giữ lại gọi là **cược hiệu lực**. Chỉ cược hiệu lực mới thắng, thua, chịu phí, hoặc được chia hũ.

Hoàn cân cửa dùng journal `REFUND`: Locked về Available đúng số xu hoàn. Không thu phí trên phần hoàn.

### 5.1 Ví dụ FIFO

Cửa `XIU` nhận lần lượt 100 rồi 100. `xiu_total = 200`.

Cửa `TAI` nhận lần lượt 100, 80, 70. `tai_total = 250`.

`matched = 200`, `excess = 50`. Cửa nặng là `TAI`.

- Giữ đủ lệnh `TAI` 100.
- Giữ đủ lệnh `TAI` 80. Tổng giữ = 180.
- Lệnh `TAI` 70: giữ 20, hoàn 50.

Sau cân cửa: `TAI` hiệu lực 200, `XIU` hiệu lực 200.

### 5.2 Ví dụ một cửa trống

Chỉ có cược `TAI` tổng 500, không có cược `XIU`. `matched = 0`. Hoàn toàn bộ 500 theo FIFO, thực tế là hoàn hết mọi lệnh `TAI`. Phiên không còn cược hiệu lực. Không thu phí, không trích hũ, không chia hũ dù có ra Bão.

### 5.3 Hoàn một phần

Một lệnh cược được tách thành phần giữ và phần hoàn. Phần giữ vẫn là một cược hiệu lực của user đó. Lịch sử lưu cả số đặt ban đầu, số hoàn, và số hiệu lực.

## 6. Phí sàn

Phí sàn mặc định **bật**, tỷ lệ **2%** lãi thắng. Phân tích nghiệp vụ ghi phí khoảng 2%; P0 chốt đúng 2%.

Chỉ thu phí khi cửa người chơi thắng. Cược thua không chịu phí. Phần hoàn cân cửa không chịu phí. Tiền chia hũ không chịu phí.

Với một user, gọi `S` là tổng cược hiệu lực của user trên cửa thắng.

- Lãi gộp `profit = S` vì tỷ lệ thắng là 1:1.
- Phí `fee = floor(profit * fee_bps / 10000)` với `fee_bps` mặc định `200`.
- Xu trả về Available `credit = S + profit - fee = 2S - fee`.

Ví dụ: `S = 100`, `fee = floor(100 * 200 / 10000) = 2`, `credit = 198`.

Nếu `fee = 0`, không ghi journal `FEE`.

Khi cấu hình tắt phí, `fee = 0` và `credit = 2S`.

Journal thắng gộp phí, ví dụ `S = 100`, `fee = 2`, `credit = 198`:

| Tài khoản | Nợ | Có |
|---|---:|---:|
| Locked user | 100 | |
| HOUSE | 100 | |
| Available user | | 198 |
| FEE | | 2 |

HOUSE chi đủ lãi gộp `S`. Phí lấy từ tiền thắng trước khi cộng Available. Nếu `fee = 0`, bỏ dòng FEE và Available nhận `2S`. Có thể tách journal `FEE` riêng cùng `business_ref`, miễn tổng xu user nhận vẫn là `credit`.

Cược thua: `SETTLE_LOSS` toàn bộ `S` hiệu lực từ Locked sang HOUSE.

## 7. Hũ Bão

Pool Jackpot: `pool_code = tai-xiu`.

### 7.1 Trích hũ

Sau cân cửa, nếu tổng cược hiệu lực cả bàn `accepted_total > 0`:

`contribute = floor(accepted_total * contribute_bps / 10000)` với `contribute_bps` mặc định `100` (1%).

Nếu `contribute > 0`, ghi `JACKPOT_CONTRIBUTE` từ HOUSE sang pool `tai-xiu`. Trích hũ chạy cả khi phiên không ra Bão.

Người chơi không bị trừ thêm ngoài tiền cược. Phí sàn và trích hũ là hai khoản khác nhau.

### 7.2 Điều kiện nổ hũ

Hũ chỉ nổ khi đủ cả ba điều kiện:

1. Kết quả phiên là Bão, tức 3 xúc xắc cùng một mặt.
2. `accepted_total > 0` sau cân cửa.
3. Số dư Có của pool `tai-xiu` tại lúc khóa trả thưởng `pool_balance > 0`.

Mặt của bộ ba không đổi điều kiện. Cả 6 bộ Bão đều nổ hũ như nhau. Tổng điểm không thay điều kiện nổ.

Không nổ hũ khi ra Tài hoặc Xỉu thường.

### 7.3 Chia hũ

Người đủ điều kiện là user có tổng cược hiệu lực `S_u > 0` trong phiên đó, bất kể user đặt Tài hay Xỉu. Khi Bão, cả hai cửa đều thua ván 1:1; hũ là khoản trả riêng.

`pool_balance` là số dư ngay sau journal trích hũ của chính phiên này.

Phần của user:

`share_u = floor(pool_balance * S_u / accepted_total)`

Tổng các `share_u` có thể nhỏ hơn `pool_balance`. Phần dư:

`remainder = pool_balance - sum(share_u)`

Cộng `remainder` vào `share` của user có `S_u` lớn nhất. Nếu nhiều user cùng `S_u` lớn nhất, chọn user có `bet_seq` nhỏ nhất trong các cược hiệu lực của họ. Nếu vẫn hòa, chọn `user_id` nhỏ hơn theo thứ tự chuỗi UUID.

Mỗi user có `share_u > 0` nhận `JACKPOT_PAYOUT` từ pool `tai-xiu` vào Available. Pool không được chi quá số dư. Khóa dòng tài khoản Jackpot trước khi chia.

Sau khi chia hết, số dư pool về 0. Các phiên sau trích tiếp. P0 không seed lại hũ từ ISSUANCE.

Ví dụ: `pool_balance = 1000`, hai user hiệu lực 30 và 70. `share = 300` và `700`, `remainder = 0`.

Ví dụ dư: `pool_balance = 1000`, ba user hiệu lực 10, 10, 10. Mỗi người `floor(1000 * 10 / 30) = 333`. `remainder = 1`. User có `bet_seq` hiệu lực nhỏ nhất nhận thêm 1.

## 8. Thứ tự settlement

Sau khi có kết quả, làm đúng thứ tự:

1. Khóa phiên, không nhận thêm cược.
2. Nếu Bão hoặc không, trước hết trả kết quả ván thường trên cược hiệu lực: thắng thì `SETTLE_WIN` kèm phí, thua thì `SETTLE_LOSS`.
3. Trích hũ nếu `contribute > 0`.
4. Nếu đủ điều kiện nổ hũ, chia hũ theo mục 7.3.
5. Ghi `game_hands` / `hand_history`, rồi phát `hand.settled`.

Idempotency gợi ý, khớp ledger:

- `tai-xiu:lock:{hand_id}:{user_id}:{bet_seq}`
- `tai-xiu:refund-balance:{hand_id}:{user_id}:{bet_seq}`
- `tai-xiu:settle:{hand_id}:{user_id}`
- `tai-xiu:jackpot-contribute:{hand_id}`
- `tai-xiu:jackpot-pay:{hand_id}:{user_id}`

Chạy lại cùng key và cùng payload không trả lần hai.

## 9. Case biên

| Tình huống | Xử lý |
|---|---|
| Cược gửi ở giây cuối `BETTING` | Nhận nếu `LOCK` commit trước mốc 45.000 ms |
| Hai tab cùng đặt, Available chỉ đủ một lệnh | Ledger khóa dòng; lệnh sau bị từ chối nếu không đủ Available |
| User đặt Tài rồi đặt Xỉu | Từ chối lệnh Xỉu; cược Tài giữ nguyên |
| Một cửa không có ai đặt | Cân cửa hoàn hết cửa còn lại; phiên không có người thắng thua |
| Cân cửa hoàn một phần lệnh | Giữ phần đầu theo FIFO, hoàn phần đuôi |
| Ra Bão | Tài và Xỉu hiệu lực đều thua; chia hũ nếu đủ mục 7.2 |
| Ra Bão nhưng `accepted_total = 0` | Không trả thưởng, không chia hũ |
| Pool hũ = 0 khi ra Bão | Ván thường vẫn xử thua; không có `JACKPOT_PAYOUT` |
| Phí tính ra 0 | Không ghi `FEE` |
| Tắt phí | Trả đủ 1:1, không journal `FEE` |
| User mất mạng | Cược đã Lock vẫn hiệu lực; settlement vẫn chạy |
| User bị khóa tài khoản sau khi đã đặt | Không nhận cược mới; settlement và hoàn cân cửa của phiên đang mở vẫn chạy |
| Sinh xúc xắc lỗi hoặc worker chết trước khi có kết quả cam kết | Hủy phiên `voided`, `REFUND` mọi xu còn Locked của phiên, không trích hũ, không chia hũ |
| Worker chết sau khi đã có kết quả cam kết | Job phục hồi đọc kết quả đã lưu và gọi lại settlement với cùng idempotency key |
| Lệnh đặt vượt `max_bet_per_user_per_hand` | Từ chối cả lệnh, không Lock một phần |

## 10. Cấu hình mặc định

| Key | Mặc định |
|---|---|
| `tai_xiu.betting_ms` | `45000` |
| `tai_xiu.balancing_ms` | `5000` |
| `tai_xiu.reveal_ms` | `10000` |
| `tai_xiu.fee_enabled` | `true` |
| `tai_xiu.fee_bps` | `200` |
| `tai_xiu.jackpot_contribute_bps` | `100` |
| `tai_xiu.min_bet` | `10` |
| `tai_xiu.max_bet_per_user_per_hand` | `100000` |
| `tai_xiu.stake_step` | `10` |

Tổng ba mốc thời gian phải luôn bằng 60.000 ms. Nếu backoffice đổi một mốc, hai mốc còn lại phải được chỉnh để phiên vẫn dài 60s. P0 worker từ chối cấu hình có tổng khác 60.000 ms.

## 11. Việc task này chưa làm

- FSM code, CSPRNG và Provably Fair: TX-T03.
- API/WS đặt cược và code cân cửa: TX-T04. Xem [`docs/tai-xiu-bets.md`](../tai-xiu-bets.md).
- Batch settlement và nổ hũ trên code: TX-T05.
- Bảng cầu: TX-T06.
