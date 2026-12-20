# BC-T01 — Đặc tả luật Baccarat

Game phiên nhà cái. Xu ảo. Không có tiền thật.

Tài liệu này chốt bảng rút lá thứ 3, tỷ lệ thưởng, Cut Card, và luật No-Commission. Backend BC-T03, BC-T04, BC-T05 bám theo đây.

## 1. Phạm vi đã chốt

| Hạng mục | Luật đã chọn |
|---|---|
| Biến thể | Punto Banco, 8 bộ bài, không đổi luật giữa ván |
| Hoa hồng Banker | **No-Commission**. Không thu 5% cửa Banker |
| Banker thắng với 6 điểm | Trả **0.5** (lãi bằng một nửa tiền cược) |
| Banker thắng với điểm khác 6 | Trả **1:1** |
| Player | Trả **1:1** |
| Tie | Trả **8:1** |
| Player Pair, Banker Pair | Mỗi cửa trả **11:1** |
| Cut Card | Không mở ván mới khi còn **14 lá trở xuống**. Ván đã chia thì chia hết, rồi đóng shoe |
| Phí sàn thêm | Không thu. Lợi thế nhà cái nằm ở tỷ lệ Tie/Pair và luật 0.5 |

`1:1` nghĩa là người thắng nhận lại gốc cộng lãi bằng gốc. `8:1` nghĩa là nhận lại gốc cộng lãi bằng 8 lần gốc. `0.5` nghĩa là nhận lại gốc cộng lãi bằng một nửa gốc.

## 2. Bộ bài và điểm

- Shoe = 8 bộ × 52 lá = **416 lá**. Chất không ảnh hưởng điểm.
- Giá trị lá: `A = 1`; `2..9` = mặt số; `10, J, Q, K = 0`.
- Điểm cửa = tổng giá trị các lá **modulo 10**. Kết quả luôn từ 0 đến 9.
- Natural: hai lá đầu của một cửa được 8 hoặc 9.

Thứ tự chia cố định: lá 1 Player, lá 2 Banker, lá 3 Player, lá 4 Banker. Lá thứ 3 nếu có: Player trước, rồi Banker.

## 3. Xào, đốt bài, Cut Card

Mỗi shoe mới:

1. Xào 416 lá bằng CSPRNG. Client không chọn thứ tự.
2. Đốt 1 lá. Gọi `B` là giá trị đốt: `A = 1`, `2..9` = mặt số, `10/J/Q/K = 10`.
3. Đốt tiếp đúng `B` lá úp. Các lá đốt không dùng cho ván.
4. Đặt Cut Card sao cho **còn đúng 14 lá** phía sau Cut Card, tính từ đỉnh shoe sau khi đã đốt.
5. Chia các ván tiếp theo từ đỉnh shoe.

Luật Cut Card:

- Nếu **trước khi chia ván**, số lá còn lại **nhỏ hơn hoặc bằng 14**, không mở ván mới. Shoe kết thúc. Hoàn mọi cược chưa khóa của phiên chưa chia; thực tế phiên chưa mở betting.
- Nếu ván đã bắt đầu chia, chia hết ván đó, kể cả khi phải lấy lá từ 14 lá cuối. Ván đó là ván cuối shoe.
- Cut Card không bao giờ được chia cho Player hoặc Banker. Cut Card chỉ là mốc đếm.
- Sau ván cuối, shoe đóng. Shoe mới xào lại từ bước 1. Lịch sử soi cầu của shoe cũ giữ để xem, không trộn sang shoe mới.

Ví dụ: sau đốt còn 400 lá. Cut Card đặt khi còn 14 lá. Khi còn 15 lá, vẫn mở ván. Nếu ván đó dùng 6 lá thì còn 9 lá. Ván kế không mở.

## 4. Luật rút lá thứ 3

Ký hiệu: `P` = điểm Player sau 2 lá. `K` = điểm Banker sau 2 lá. `T` = giá trị lá thứ 3 của Player (`0..9`). Nếu Player không rút, `T` không tồn tại.

### 4.1 Natural

Nếu `P >= 8` hoặc `K >= 8`: **không cửa nào rút lá thứ 3**. So điểm ngay.

### 4.2 Player

Chỉ xét khi không có Natural.

| Điểm Player `P` | Hành động |
|---:|---|
| 0, 1, 2, 3, 4, 5 | Rút lá thứ 3 |
| 6, 7 | Dừng |
| 8, 9 | Không xảy ra ở bước này vì đã xử lý Natural |

### 4.3 Banker khi Player dừng

Player dừng khi `P` là 6 hoặc 7, và không có Natural.

| Điểm Banker `K` | Hành động |
|---:|---|
| 0, 1, 2, 3, 4, 5 | Rút lá thứ 3 |
| 6, 7 | Dừng |

### 4.4 Banker khi Player đã rút lá thứ 3

| Điểm Banker `K` | Rút nếu `T` thuộc | Dừng nếu `T` thuộc |
|---:|---|---|
| 0 | 0,1,2,3,4,5,6,7,8,9 | — |
| 1 | 0,1,2,3,4,5,6,7,8,9 | — |
| 2 | 0,1,2,3,4,5,6,7,8,9 | — |
| 3 | 0,1,2,3,4,5,6,7,9 | 8 |
| 4 | 2,3,4,5,6,7 | 0,1,8,9 |
| 5 | 4,5,6,7 | 0,1,2,3,8,9 |
| 6 | 6,7 | 0,1,2,3,4,5,8,9 |
| 7 | — | 0,1,2,3,4,5,6,7,8,9 |

Banker 8 hoặc 9 đã dừng ở Natural, không vào bảng này.

### 4.5 Ma trận đầy đủ để viết test

Hàng = `K`. Cột = `T`. `R` = rút, `D` = dừng.

```text
K\T  0 1 2 3 4 5 6 7 8 9
0    R R R R R R R R R R
1    R R R R R R R R R R
2    R R R R R R R R R R
3    R R R R R R R R D R
4    D D R R R R R R D D
5    D D D D R R R R D D
6    D D D D D D R R D D
7    D D D D D D D D D D
```

## 5. Cửa cược

Một user được đặt đồng thời nhiều cửa trong cùng phiên, kể cả Player và Banker cùng lúc.

| Mã cửa | Thắng khi | Thua khi | Hòa / hoàn |
|---|---|---|---|
| `PLAYER` | Điểm Player > Banker | Điểm Player < Banker | Tie: hoàn gốc |
| `BANKER` | Điểm Banker > Player | Điểm Banker < Player | Tie: hoàn gốc |
| `TIE` | Hai cửa cùng điểm | Khác điểm | Không hoàn khi thua |
| `PLAYER_PAIR` | Hai lá đầu Player cùng hạng | Không cùng hạng | Không phụ thuộc cửa chính |
| `BANKER_PAIR` | Hai lá đầu Banker cùng hạng | Không cùng hạng | Không phụ thuộc cửa chính |

Pair:

- Chỉ xét **hai lá đầu**. Lá thứ 3 không tạo Pair và không phá Pair.
- Cùng hạng nghĩa là cùng mặt: hai lá `8`, hoặc hai lá `K`. Chất không cần giống.
- `10` và `J` khác hạng. Pair chỉ khi đúng cùng một hạng trong 13 hạng.
- Player Pair và Banker Pair độc lập. Cả hai có thể thắng cùng ván.
- Pair vẫn xử lý khi kết quả chính là Tie.

## 6. Tỷ lệ thưởng và số xu

Gọi `S` là tiền cược đã Lock trên cửa đó. Mọi phép chia phải ra số nguyên. Quy tắc làm tròn: **lãi lẻ bị cắt xuống** (`floor`).

| Kết quả cửa | Lãi | User nhận về Available |
|---|---|---|
| `PLAYER` thắng | `S` | `2 × S` |
| `BANKER` thắng, điểm Banker ≠ 6 | `S` | `2 × S` |
| `BANKER` thắng, điểm Banker = 6 | `floor(S / 2)` | `S + floor(S / 2)` |
| `TIE` thắng | `8 × S` | `9 × S` |
| `PLAYER_PAIR` thắng | `11 × S` | `12 × S` |
| `BANKER_PAIR` thắng | `11 × S` | `12 × S` |
| Cửa chính gặp Tie | 0 | hoàn `S` từ Locked về Available |
| Cửa thua | — | Locked chuyển về `HOUSE` |

Luật Banker 6 điểm:

- Áp dụng khi Banker thắng **và** điểm cuối của Banker bằng 6, dù Banker có 2 lá hay 3 lá.
- Natural không bao giờ là 6, nên Natural Banker thắng luôn trả 1:1.
- Ví dụ: `S = 100` → lãi 50, nhận 150. `S = 101` → lãi `floor(50.5) = 50`, nhận 151.
- Không thu thêm phí 5% sau khi trả 0.5.

Tie và Pair cùng ván: cửa `PLAYER`/`BANKER` hoàn gốc; cửa `TIE` và Pair tính riêng.

Không có Jackpot Baccarat ở P0.

## 7. Hạn mức mặc định

Số xu nguyên. Backoffice được đổi min/max trong khoảng dưới, không đổi tỷ lệ thưởng.

| Cửa | Min | Max mỗi user / phiên | Bước |
|---|---:|---:|---:|
| `PLAYER` | 10 | 10.000 | 1 |
| `BANKER` | 10 | 10.000 | 1 |
| `TIE` | 10 | 2.000 | 1 |
| `PLAYER_PAIR` | 10 | 1.000 | 1 |
| `BANKER_PAIR` | 10 | 1.000 | 1 |

Tổng cược một user trên cả 5 cửa trong một phiên không vượt 20.000.

Cược lẻ trên Banker được chấp nhận. Lãi 0.5 dùng `floor` như mục 6.

## 8. Vòng đời phiên

FSM một bàn Baccarat:

| Pha | Thời lượng | Việc được làm |
|---|---:|---|
| `BETTING` | 25 giây | Nhận cược. Mỗi lần nhận phải Lock thành công |
| `LOCKING` | 2 giây | Từ chối cược mới. Cược đã Lock giữ nguyên |
| `DEALING` | theo animation, tối đa 12 giây | Chia bài, rút lá 3 theo mục 4 |
| `SETTLEMENT` | 10 giây | Trả thưởng, broadcast kết quả, ghi `hand.settled` |

Đồng hồ lấy từ server. Lệnh tới sau khi server đã sang `LOCKING` bị từ chối, kể cả client còn thấy 1 giây.

Hủy cược: chỉ trong `BETTING`, hoàn đúng số đã Lock của lệnh đó. Sau `LOCKING` không hủy.

## 9. Hạch toán

Theo ledger spec:

1. Mỗi lệnh cược: `LOCK` Available → Locked. Idempotency `baccarat:lock:{hand_id}:{user_id}:{bet_seq}`.
2. Cửa thua: `SETTLE_LOSS` Locked → `HOUSE`.
3. Cửa thắng: `SETTLE_WIN`. Phần gốc lấy từ Locked, phần lãi lấy từ `HOUSE`, tổng về Available.
4. Tie trên cửa chính: `REFUND` Locked → Available.
5. Không ghi `FEE` cho Baccarat P0.

Một user nhiều cửa: mỗi cửa một `bet_seq`. Settlement theo từng cửa, cùng `hand_id`.

## 10. Edge cases bắt buộc

| Tình huống | Xử lý |
|---|---|
| Player Natural 8, Banker 7 | Không rút. Player thắng 1:1. Pair vẫn xét 2 lá đầu |
| Cả hai Natural 9 | Tie. Hoàn Player và Banker. Tie trả 8:1 |
| Player 5 rút ra `T = 8`, Banker 3 | Banker dừng theo bảng mục 4.4 |
| Player 6, Banker 5 | Player dừng. Banker rút vì Banker 0–5 khi Player dừng |
| Banker thắng 6 với 2 lá | Trả 0.5 |
| Banker thắng 6 với 3 lá | Trả 0.5 |
| Banker thắng 7 | Trả 1:1 |
| Player Pair thắng, cửa Player thua | Pair vẫn trả 11:1 |
| Hết 14 lá trước ván mới | Đóng shoe, không chia |
| Cut Card lộ giữa lúc đang chia | Chia hết ván hiện tại, rồi đóng shoe |
| Cược sau `LOCKING` | Từ chối, không Lock |
| Available không đủ | Ledger từ chối, worker không nhận cược |
| Server dừng sau Lock, trước settlement | Giữ Locked. Job phục hồi settlement cùng idempotency key |
| User bị khóa giữa phiên | Không nhận cược mới. Cược đã Lock vẫn settlement |

## 11. Việc tài liệu này không làm

- Shoe manager và CSPRNG: BC-T03.
- Code rule engine: BC-T04.
- FSM và batch settlement: BC-T05.
- Năm bảng soi cầu: BC-T06.
- UI: BC-T02, BC-T07, BC-T08, BC-T09.
