# BCU-T01 — Đặc tả luật Bầu Cua

`game_code`: `bau-cua`. Game phiên nhà cái. Xu ảo. Không có tiền thật.

Acceptance BCU-T01: vòng đời phiên 45s, tỷ lệ trả thưởng theo số mặt xuất hiện, cơ chế nhân thưởng ngẫu nhiên. Phí sàn chỉ trừ khi cấu hình bật.

Hạch toán: [`docs/ledger-spec.md`](../ledger-spec.md).

## 1. Kết quả

Mỗi phiên lắc 3 xúc xắc. Mỗi xúc xắc ra một trong 6 mặt, xác suất đều `1/6`, độc lập.

| Mã | Mặt |
|---:|---|
| 0 | `BAU` — Bầu |
| 1 | `CUA` — Cua |
| 2 | `TOM` — Tôm |
| 3 | `CA` — Cá |
| 4 | `GA` — Gà |
| 5 | `NAI` — Nai |

Kết quả là bộ 3 mã. Thứ tự xúc xắc được lưu để đối soát. Trả thưởng chỉ dùng số lần mỗi mặt xuất hiện, không dùng thứ tự.

Gọi `count(F)` là số xúc xắc hiện mặt `F`. `count(F)` bằng 0, 1, 2 hoặc 3. Tổng `count` của 6 mặt luôn bằng 3.

## 2. Cửa cược

Có đúng 6 cửa, trùng 6 mặt. Người chơi được đặt một hoặc nhiều cửa trong cùng phiên. Cược thêm vào một cửa thì cộng dồn vào tổng cược cửa đó.

Không có cửa phụ. Không có cân cửa.

## 3. Tỷ lệ theo số mặt

Gọi `S` là tổng cược hiệu lực của user trên cửa `F`.

| `count(F)` | Kết quả cửa | Lãi | Xu trả về Available |
|---:|---|---|---|
| 0 | Thua | 0 | 0, mất `S` |
| 1 | Thắng 1:1 | `S * 1` | `2S` trước phí và trước hệ số |
| 2 | Thắng 1:2 | `S * 2` | `3S` trước phí và trước hệ số |
| 3 | Thắng 1:3 | `S * 3` | `4S` trước phí và trước hệ số |

Công thức gốc, chưa nhân hệ số và chưa trừ phí:

- Nếu `count = 0`: thua `S`.
- Nếu `count >= 1`: `profit = S * count`, `credit = S + profit`.

Đây đúng nghĩa hoàn gốc cộng thưởng theo số mặt xuất hiện.

Ví dụ `S = 100`:

- Ra 1 mặt: lãi 100, nhận 200.
- Ra 2 mặt: lãi 200, nhận 300.
- Ra 3 mặt: lãi 300, nhận 400.

User đặt nhiều cửa được tất toán từng cửa rồi cộng lại. Một phiên luôn có ít nhất 3 cửa thua nếu user đặt cả 6 cửa, vì chỉ có 3 xúc xắc.

## 4. Nhân thưởng ngẫu nhiên

Hệ số nhân là một số `M` của cả phiên, dùng chung cho mọi người chơi.

`M` chỉ áp vào phần lãi của cửa thắng. Gốc cược không nhân.

- Cấu hình `bau_cua.multiplier_enabled` mặc định `true`.
- Khi tắt, `M = 1` và không quay hệ số.
- Khi bật, sau khi đã có 3 mặt xúc xắc, quay `M` một lần bằng CSPRNG.

Bảng hệ số, tổng trọng số 1.000:

| `M` | Trọng số | Xác suất |
|---:|---:|---:|
| 1 | 940 | 0.940 |
| 2 | 45 | 0.045 |
| 3 | 12 | 0.012 |
| 5 | 3 | 0.003 |

Cách quay: lấy số nguyên đều `roll` trong `0..999`.

| `roll` | `M` |
|---|---:|
| `0 .. 939` | 1 |
| `940 .. 984` | 2 |
| `985 .. 996` | 3 |
| `997 .. 999` | 5 |

Kỳ vọng `M` = `1.081`.

Lãi sau hệ số: `profit_m = profit * M = S * count * M`.

`M` được công bố cùng kết quả xúc xắc. Mọi cửa thắng trong phiên dùng cùng `M`. Cửa thua không nhận hệ số.

Ví dụ `S = 100`, `count = 2`, `M = 3`: `profit_m = 600`, nhận `700` trước phí.

## 5. Phí sàn

Phí sàn **chỉ trừ khi cấu hình bật**.

Mặc định P0: `bau_cua.fee_enabled = false`. Khi tắt, không tính phí và không ghi journal `FEE`.

Khi bật, phí lấy trên lãi sau hệ số của từng cửa thắng:

`fee = floor(profit_m * fee_bps / 10000)` với `fee_bps` mặc định `200` (2%).

`credit = S + profit_m - fee`.

Cửa thua không chịu phí. Nếu `fee = 0`, không ghi `FEE`.

Ví dụ phí bật, `S = 100`, `count = 2`, `M = 1`: `profit_m = 200`, `fee = 4`, `credit = 296`.

Ví dụ phí bật, `S = 100`, `count = 1`, `M = 5`: `profit_m = 500`, `fee = 10`, `credit = 590`.

Phí tính riêng từng cửa thắng rồi cộng. Không tính phí trên tổng lãi của user theo một lần `floor` khác với tổng phí từng cửa. P0 chốt `floor` theo từng cửa.

## 6. Phiên 45 giây

Một phiên dài đúng 45.000 ms theo đồng hồ server. Phiên sau mở ngay khi phiên trước hết giờ.

| Pha | Mốc trong phiên | Thời lượng | Việc được làm |
|---|---|---|---|
| `SHAKING` | 0 đến trước 2.000 ms | 2s | Sinh và cam kết 3 xúc xắc; quay `M` nếu hệ số bật; chưa nhận cược |
| `BETTING` | 2.000 đến trước 32.000 ms | 30s | Nhận cược, hủy cược, rebet |
| `LOCKING` | 32.000 đến trước 35.000 ms | 3s | Khóa bàn, từ chối cược mới |
| `REVEALING` | 35.000 đến trước 45.000 ms | 10s | Mở kết quả, áp `M`, trả thưởng, trừ phí nếu bật |

Tổng 2 + 30 + 3 + 10 = 45 giây. Task BCU-T01 chốt phiên 45s.

Luật đồng hồ:

- Chỉ nhận đặt, hủy, rebet khi server đang `BETTING` và thao tác xu commit trước mốc 32.000 ms.
- Từ mốc 32.000 ms, từ chối lệnh cược.
- 3 mặt và `M` được sinh trong `SHAKING`, trước khi mở cược. Chỉ công bố khi vào `REVEALING`.

Sinh `M` trước lúc nhận cược để hệ số không đổi sau khi đã thấy tiền bàn.

## 7. Hạn mức

| Tham số | Mặc định |
|---|---:|
| `min_bet` | 10 |
| `stake_step` | 10 |
| `user_max_per_door` | 50.000 |
| `user_max_per_hand` | 150.000 |

Mỗi lệnh phải ≥ `min_bet`, chia hết cho `stake_step`, không làm tổng cửa vượt `user_max_per_door`, và không làm tổng mọi cửa của user trong phiên vượt `user_max_per_hand`.

P0 không đặt trần tổng bàn. Rủi ro nằm ở tỷ lệ trả và bảng hệ số.

Hủy cược trong `BETTING` được hoàn bằng `REFUND`. Rebet chép cược phiên liền trước, từng cửa kiểm tra lại hạn mức và số dư.

## 8. Settlement

Khi vào `REVEALING`:

1. Công bố 3 mặt và `M`.
2. Với mỗi user, với mỗi cửa còn cược hiệu lực:
   - `count = 0`: `SETTLE_LOSS` số `S`.
   - `count >= 1`: tính `profit_m`, tính `fee` nếu phí bật, trả `credit` bằng journal thắng.
3. Ghi lịch sử, phát `hand.settled`.

Idempotency gợi ý:

- `bau-cua:lock:{hand_id}:{user_id}:{bet_seq}`
- `bau-cua:refund-cancel:{hand_id}:{user_id}:{bet_seq}`
- `bau-cua:settle:{hand_id}:{user_id}`

## 9. RTP tham chiếu

Các số dưới đây để đối soát, không thay công thức trả thưởng.

Một cửa, xúc xắc công bằng:

- `P(count=0) = 125/216`
- `P(count=1) = 75/216`
- `P(count=2) = 15/216`
- `P(count=3) = 1/216`

Khi `M = 1` và phí tắt, kỳ vọng xu nhận lại trên 1 xu cược là `199/216`, khoảng `92.13%`.

Khi hệ số bật theo bảng mục 4 và phí tắt, lãi được nhân kỳ vọng `1.081`, RTP tham chiếu khoảng `96.18%`.

Khi phí bật 2% trên lãi, RTP thấp hơn mức tương ứng ở trên.

## 10. Case biên

| Tình huống | Xử lý |
|---|---|
| Ba xúc xắc ra 3 mặt khác nhau | Mỗi mặt thắng `count = 1`; ba cửa còn lại thua |
| Hai xúc xắc cùng mặt, một mặt khác | Cửa trùng thắng `count = 2`; cửa mặt lẻ thắng `count = 1` |
| Ba xúc xắc cùng một mặt | Cửa đó thắng `count = 3`; năm cửa còn lại thua |
| User đặt cả 6 cửa | Tất toán đủ 6 cửa; tổng nhận bằng tổng các cửa thắng |
| Hệ số tắt | `M = 1` |
| Hệ số bật và `M = 5` | Chỉ nhân lãi cửa thắng |
| Phí tắt | Không trừ phí dù `M > 1` |
| Phí bật, lãi sau hệ số nhỏ | `fee` có thể bằng 0; không ghi `FEE` |
| Hủy cược trong `BETTING` | Hoàn đúng cửa đã hủy |
| Cược commit khi đã `LOCKING` | Từ chối; nếu đã Lock thì Refund ngay |
| Mất mạng sau khi đặt | Cược giữ, settlement vẫn chạy |
| User bị khóa sau khi đặt | Không nhận lệnh mới; settlement vẫn chạy |
| Sinh xúc xắc hoặc hệ số lỗi | Hủy phiên, `REFUND` mọi cược còn Locked |
| Worker chết sau khi đã có kết quả và `M` | Phục hồi đúng kết quả đã lưu, không quay lại `M` |
| Lệnh vượt hạn mức | Từ chối cả lệnh |

## 11. Cấu hình mặc định

| Key | Mặc định |
|---|---|
| `bau_cua.shaking_ms` | `2000` |
| `bau_cua.betting_ms` | `30000` |
| `bau_cua.locking_ms` | `3000` |
| `bau_cua.revealing_ms` | `10000` |
| `bau_cua.multiplier_enabled` | `true` |
| `bau_cua.fee_enabled` | `false` |
| `bau_cua.fee_bps` | `200` |
| `bau_cua.min_bet` | `10` |
| `bau_cua.stake_step` | `10` |
| `bau_cua.user_max_per_door` | `50000` |
| `bau_cua.user_max_per_hand` | `150000` |

Tổng bốn mốc thời gian phải luôn bằng 45.000 ms. Worker P0 từ chối cấu hình có tổng khác 45.000 ms.

Đổi bảng trọng số hệ số phải giữ tổng trọng số 1.000 và phải tính lại RTP tham chiếu trước khi bật.

## 12. Việc task này chưa làm

- FSM, CSPRNG, sinh `M`: BCU-T03.
- API/WS đặt nhiều cửa: BCU-T04, [`docs/bau-cua-bets.md`](../bau-cua-bets.md).
- Code trả thưởng x1/x2/x3, hệ số, và phí theo cấu hình: BCU-T05.
