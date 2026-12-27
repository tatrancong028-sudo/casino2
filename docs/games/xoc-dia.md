# XD-T01 — Đặc tả luật Xóc Đĩa

`game_code`: `xoc-dia`. Game phiên nhà cái. Xu ảo. Không có tiền thật.

Acceptance XD-T01: phiên 45s, Chẵn/Lẻ 1:0.96, 4 Đỏ/Trắng 1:12, cửa 3-1 1:2.6, giới hạn trần cược.

Hạch toán: [`docs/ledger-spec.md`](../ledger-spec.md).

## 1. Kết quả

Mỗi phiên có 4 quân vị. Mỗi quân ra `RED` hoặc `WHITE`, xác suất đều `1/2`, độc lập. Có 16 kết quả, mỗi kết quả xác suất `1/16`.

Gọi `red_count` là số quân `RED`. `white_count = 4 - red_count`.

| `red_count` | Cửa vị khớp | Chẵn / Lẻ |
|---:|---|---|
| 4 | `FOUR_RED` | Chẵn |
| 3 | `THREE_RED` | Lẻ |
| 2 | không có cửa vị | Chẵn |
| 1 | `THREE_WHITE` | Lẻ |
| 0 | `FOUR_WHITE` | Chẵn |

Chẵn khi `red_count` chẵn: 0, 2, 4. Lẻ khi `red_count` lẻ: 1, 3.

## 2. Sáu cửa cược

| Mã cửa | Tên | Thắng khi | Tỷ lệ |
|---|---|---|---|
| `EVEN` | Chẵn | `red_count` chẵn | 1:0.96 |
| `ODD` | Lẻ | `red_count` lẻ | 1:0.96 |
| `FOUR_RED` | 4 Đỏ | 4 quân `RED` | 1:12 |
| `FOUR_WHITE` | 4 Trắng | 4 quân `WHITE` | 1:12 |
| `THREE_RED` | 3 Đỏ 1 Trắng | đúng 3 `RED` | 1:2.6 |
| `THREE_WHITE` | 3 Trắng 1 Đỏ | đúng 3 `WHITE` | 1:2.6 |

Người chơi được đặt nhiều cửa trong cùng phiên, kể cả `EVEN` cùng `FOUR_RED`. Mỗi cửa tất toán riêng. Ví dụ ra 4 Đỏ: cửa `EVEN` và cửa `FOUR_RED` đều thắng nếu user đã đặt.

Được đặt cả `EVEN` và `ODD` trong cùng phiên. Hai cửa này không triệt tiêu nhau.

Cùng một cửa, các lệnh sau cộng vào tổng cược của user trên cửa đó.

## 3. Ý nghĩa tỷ lệ và công thức trả

Tỷ lệ `1:x` nghĩa là thắng thì nhận lại gốc, cộng lãi bằng `x` lần tiền cược. Thua thì mất gốc.

Gọi `S` là tổng cược hiệu lực của user trên một cửa.

| Cửa | Lãi khi thắng | Xu trả về Available khi thắng |
|---|---|---|
| `EVEN`, `ODD` | `floor(S * 96 / 100)` | `S + floor(S * 96 / 100)` |
| `FOUR_RED`, `FOUR_WHITE` | `S * 12` | `S * 13` |
| `THREE_RED`, `THREE_WHITE` | `floor(S * 26 / 10)` | `S + floor(S * 26 / 10)` |

Vì `stake_step = 10`, các phép trên luôn ra số nguyên với mức cược hợp lệ. Vẫn giữ `floor` để công thức không phụ thuộc bước cược.

Ví dụ `S = 100`:

- Thắng Chẵn: lãi 96, nhận 196.
- Thắng 4 Đỏ: lãi 1.200, nhận 1.300.
- Thắng 3 Đỏ 1 Trắng: lãi 260, nhận 360.

Thua cửa: `SETTLE_LOSS` số `S` từ Locked sang HOUSE.

Thắng cửa: Locked `S`, HOUSE trả phần lãi, Available nhận gốc cộng lãi.

Xóc Đĩa không thu phí sàn thêm. Lợi thế nhà cái đã nằm trong các tỷ lệ trên. Không ghi journal `FEE` cho game này.

Không có hũ.

## 4. Phiên 45 giây

Một phiên dài đúng 45.000 ms theo đồng hồ server. Phiên sau mở ngay khi phiên trước hết giờ.

| Pha | Mốc trong phiên | Thời lượng | Việc được làm |
|---|---|---|---|
| `SHAKING` | 0 đến trước 2.000 ms | 2s | Sinh và cam kết 4 quân, chưa nhận cược |
| `BETTING` | 2.000 đến trước 32.000 ms | 30s | Nhận cược, hủy cược, rebet, x2 |
| `LOCKING` | 32.000 đến trước 35.000 ms | 3s | Khóa bàn, từ chối cược mới |
| `OPENING` | 35.000 đến trước 45.000 ms | 10s | Mở bát, trả thưởng |

Tổng 2 + 30 + 3 + 10 = 45 giây. Task XD-T01 chốt phiên 45s. Các pha trên giữ `BETTING` 30s của phân tích nghiệp vụ và thêm `SHAKING` 2s để đủ 45s.

Luật đồng hồ:

- Chỉ nhận đặt, hủy, rebet, x2 khi server đang `BETTING` và thao tác xu commit trước mốc 32.000 ms.
- Từ mốc 32.000 ms, mọi lệnh cược bị từ chối.
- Kết quả 4 quân được sinh trong `SHAKING`, trước khi mở cược. Mặt quân chỉ công bố khi vào `OPENING`.

## 5. Trần cược

Trần gồm hạn mức từng lệnh của user và trần tổng bàn trên hai cửa 1:12.

Mặc định P0:

| Tham số | Mặc định |
|---|---:|
| `min_bet` | 10 |
| `stake_step` | 10 |
| `user_max_even_odd` | 100.000 |
| `user_max_three_one` | 20.000 |
| `user_max_four_same` | 5.000 |
| `table_max_four_red` | 20.000 |
| `table_max_four_white` | 20.000 |

Luật nhận một lệnh đặt thêm `A` xu vào cửa `D` của user `U`:

1. `A >= min_bet`, `A` chia hết cho `stake_step`.
2. Tổng cược hiện còn hiệu lực của `U` trên `D`, cộng `A`, không vượt hạn mức user của nhóm cửa đó.
3. Nếu `D` là `FOUR_RED`, tổng cược còn hiệu lực của cả bàn trên `FOUR_RED`, cộng `A`, không vượt `table_max_four_red`.
4. Nếu `D` là `FOUR_WHITE`, kiểm tra tương tự với `table_max_four_white`.
5. Available của `U` đủ để Lock `A`.

Nếu một điều kiện sai, từ chối cả lệnh. Không nhận một phần của lệnh.

Trần bàn chỉ áp cho `FOUR_RED` và `FOUR_WHITE`. Bốn cửa còn lại không có trần tổng bàn ở P0; chúng vẫn chịu hạn mức user.

Hủy cược trong `BETTING` làm giảm tổng bàn và tổng user, nên chỗ trần được mở lại cho lệnh sau.

### 5.1 Hủy, rebet, x2

- Hủy: chỉ trong `BETTING`. User hủy được từng cửa hoặc mọi cửa của mình trong phiên. Hoàn bằng `REFUND` đúng số đang Locked cho các cược đó.
- Rebet: chép các cửa và số xu user đã đặt ở phiên liền trước của cùng bàn. Từng cửa phải qua lại đủ luật trần và số dư. Cửa nào không qua thì bỏ cửa đó, các cửa còn lại vẫn nhận nếu client gửi theo từng cửa. P0 server xử lý rebet như nhiều lệnh đặt; cửa thất bại không làm hủy cửa đã nhận thành công trước đó trong cùng lần rebet, và response phải liệt kê cửa bị từ chối.
- x2: với mỗi cửa user đang có cược trong phiên hiện tại, đặt thêm đúng bằng số xu hiện có trên cửa đó. Từng cửa kiểm tra trần và số dư như lệnh đặt mới. Cửa không đủ điều kiện bị từ chối, cửa khác vẫn được nhân nếu đủ.

## 6. Settlement

Khi vào `OPENING`:

1. Xác định các cửa thắng theo mục 1 và 2.
2. Với mỗi user, duyệt từng cửa user còn cược hiệu lực.
3. Cửa thắng trả theo mục 3. Cửa thua mất cược.
4. Cộng kết quả mọi cửa của user. Một user có thể vừa thắng một cửa vừa thua cửa khác trong cùng phiên.
5. Ghi lịch sử, phát `hand.settled`.

Không có cân cửa. Không hoàn xu vì kết quả.

Idempotency gợi ý:

- `xoc-dia:lock:{hand_id}:{user_id}:{bet_seq}`
- `xoc-dia:refund-cancel:{hand_id}:{user_id}:{bet_seq}`
- `xoc-dia:settle:{hand_id}:{user_id}`

## 7. Case biên

| Tình huống | Xử lý |
|---|---|
| Đặt `EVEN` và `FOUR_RED`, ra 4 Đỏ | Trả cả hai cửa |
| Đặt `ODD` và `THREE_RED`, ra 3 Đỏ 1 Trắng | Trả cả hai cửa |
| Đặt `EVEN`, ra 2 Đỏ 2 Trắng | `EVEN` thắng; không cửa vị nào thắng |
| Lệnh làm tổng bàn `FOUR_RED` vượt 20.000 | Từ chối lệnh đó |
| Hai lệnh cùng lúc làm vượt trần bàn | Lệnh khóa được tổng bàn trước và còn chỗ thì nhận; lệnh sau bị từ chối nếu vượt |
| Hủy cược 4 Đỏ trong `BETTING` | Hoàn xu, giảm tổng bàn |
| Rebet vượt trần | Cửa vượt bị từ chối, báo rõ cửa đó |
| x2 làm vượt hạn mức user | Từ chối phần x2 của cửa đó |
| Cược commit đúng lúc sang `LOCKING` | Từ chối; nếu đã Lock thì Refund ngay |
| Mất mạng sau khi đặt | Cược giữ nguyên, settlement vẫn chạy |
| User bị khóa sau khi đặt | Không nhận lệnh mới; settlement phiên đang mở vẫn chạy |
| Sinh 4 quân lỗi | Hủy phiên, `REFUND` mọi cược còn Locked, không trả thưởng |
| Worker chết sau khi đã có kết quả | Phục hồi và settlement lại với cùng key |
| `S` không chia hết để ra lãi nguyên nếu cấu hình bước cược bị đổi | Vẫn `floor`; P0 giữ bước 10 |

## 8. Cấu hình mặc định

| Key | Mặc định |
|---|---|
| `xoc_dia.shaking_ms` | `2000` |
| `xoc_dia.betting_ms` | `30000` |
| `xoc_dia.locking_ms` | `3000` |
| `xoc_dia.opening_ms` | `10000` |
| `xoc_dia.even_odd_payout_num` | `96` |
| `xoc_dia.even_odd_payout_den` | `100` |
| `xoc_dia.four_same_odds` | `12` |
| `xoc_dia.three_one_payout_num` | `26` |
| `xoc_dia.three_one_payout_den` | `10` |
| `xoc_dia.min_bet` | `10` |
| `xoc_dia.stake_step` | `10` |
| `xoc_dia.user_max_even_odd` | `100000` |
| `xoc_dia.user_max_three_one` | `20000` |
| `xoc_dia.user_max_four_same` | `5000` |
| `xoc_dia.table_max_four_red` | `20000` |
| `xoc_dia.table_max_four_white` | `20000` |

Tổng bốn mốc thời gian phải luôn bằng 45.000 ms. Worker P0 từ chối cấu hình có tổng khác 45.000 ms.

Tỷ lệ trả P0 giữ đúng acceptance: 1:0.96, 1:12, 1:2.6. Đổi tỷ lệ không thuộc phạm vi vận hành thường; nếu backoffice đổi, phải ghi audit.

## 9. Việc task này chưa làm

- FSM và CSPRNG: XD-T03.
- Batch settlement: XD-T05.

Đặt cược XD-T04: [`docs/xoc-dia-betting.md`](../xoc-dia-betting.md).
