# PK-T01 — Đặc tả nghiệp vụ Poker Texas Hold'em

Ring game xu ảo. Không phải giải đấu. Không có tiền thật.

Tài liệu này chốt buy-in, vị trí Dealer/SB/BB, Min-Raise, All-in, side pot, rake cap và time-bank. Backend PK-T03 đến PK-T07 bám theo đây.

## 1. Phạm vi đã chốt

| Hạng mục | Luật đã chọn |
|---|---|
| Biến thể | Texas Hold'em, No-Limit, ring game |
| Số ghế | Bàn 6-max hoặc 9-max. Ván chạy khi có **2 đến 9** người đủ điều kiện |
| Blind | Small Blind và Big Blind. Không có ante |
| Buy-in | Min **40 BB**, max **100 BB** |
| Min-Raise | Tố lên ít nhất mức cược hiện tại cộng bước tố đủ gần nhất |
| All-in thiếu bước tố | Không mở lại quyền tố cho người đã hành động, trừ khi tổng các all-in ngắn đủ một bước tố đủ |
| Rake | **5%** pot sau Flop, có cap theo mức bàn. Không Flop thì không thu rake |
| Time-bank | 15 giây suy nghĩ + 30 giây time-bank mỗi người mỗi lần ngồi bàn |
| Chip lẻ khi chia pot | Chia đều. Xu dư lần lượt cho người thắng gần nút Dealer nhất theo chiều kim đồng hồ |

## 2. Mức bàn

Mỗi bàn một cặp blind cố định.

| Mã bàn | SB | BB | Buy-in min | Buy-in max | Rake cap |
|---|---:|---:|---:|---:|---:|
| `NL10` | 5 | 10 | 400 | 1.000 | 30 |
| `NL20` | 10 | 20 | 800 | 2.000 | 50 |
| `NL50` | 25 | 50 | 2.000 | 5.000 | 100 |
| `NL100` | 50 | 100 | 4.000 | 10.000 | 150 |
| `NL200` | 100 | 200 | 8.000 | 20.000 | 250 |
| `NL500` | 250 | 500 | 20.000 | 50.000 | 400 |

Buy-in min = `40 × BB`. Buy-in max = `100 × BB`.

## 3. Buy-in, re-buy, rời bàn

- Ngồi ghế: chọn số xu `B` với `buy-in min <= B <= buy-in max` và `B <= Available`.
- Buy-in: `LOCK` Available → Locked với `business_ref` của bàn. Stack trên bàn = số Locked đó. Ledger không giữ stack riêng ngoài Locked.
- Re-buy chỉ **giữa hai ván**, khi stack `< buy-in max`. Được cộng tối đa `buy-in max - stack`. Không re-buy giữa ván.
- Stack `= 0` sau ván: phải re-buy ít nhất mức min nếu Available đủ, hoặc đứng dậy. Không chia bài cho ghế stack 0.
- Đứng dậy giữa ván: không được. Yêu cầu rời bàn chỉ có hiệu lực sau khi ván hiện tại settlement. Trong ván, người chơi vẫn phải hành động; timeout áp dụng như mục 10.
- Đứng dậy giữa hai ván: stack Locked còn lại `REFUND` về Available. Rake đã thu ở các ván trước không hoàn.

Một user một ghế trên một bàn. Một user được ngồi nhiều bàn khác nhau nếu Available đủ từng buy-in.

## 4. Nút Dealer, SB, BB

Ghế đánh số theo chiều kim đồng hồ.

Ván đầu của bàn: nút Dealer ở ghế đang ngồi có chỉ số nhỏ nhất trong các ghế đủ điều kiện chia bài.

Các ván sau: nút chuyển sang ghế đủ điều kiện tiếp theo theo chiều kim đồng hồ. Ghế sit-out hoặc stack 0 bị bỏ qua.

### 4.1 Từ 3 người trở lên

- SB = ghế đủ điều kiện đầu tiên bên trái nút Dealer.
- BB = ghế đủ điều kiện đầu tiên bên trái SB.
- Pre-flop: người hành động đầu là ghế đủ điều kiện đầu tiên bên trái BB.
- Post-flop: người hành động đầu là ghế còn trong ván đầu tiên bên trái nút Dealer.

### 4.2 Heads-up còn đúng 2 người

- Nút Dealer **đồng thời là SB**.
- Người còn lại là BB.
- Pre-flop: SB/Dealer hành động trước.
- Post-flop: BB hành động trước.

### 4.3 Người mới và blind

- Người mới ngồi chờ đến khi BB đi tới ghế mình rồi mới được chia bài. Không post dead blind để vào giữa vòng.
- Nếu SB không đủ stack để post đủ SB: post hết stack, all-in. Pot vẫn chạy.
- Nếu BB không đủ stack để post đủ BB: post hết stack, all-in.
- Người phải post BB mà stack = 0 không được chia bài.

## 5. Chia bài và vòng cược

Mỗi người còn trong ván nhận 2 lá tẩy. Năm lá chung: Flop 3, Turn 1, River 1. Đốt 1 lá trước Flop, trước Turn, trước River. Lá đốt không mở.

Bốn vòng: Pre-flop, Flop, Turn, River.

Hành động hợp lệ khi đến lượt:

| Lệnh | Điều kiện |
|---|---|
| `FOLD` | Luôn được. Bỏ bài, mất quyền thắng pot |
| `CHECK` | Không còn mức cược phải theo trên vòng này |
| `CALL` | Có mức cược phải theo. Bỏ thêm đúng phần còn thiếu, hoặc hết stack |
| `BET` | Chưa ai bet trên vòng này. Số bet `>= BB`, hoặc hết stack nếu stack `< BB` |
| `RAISE` | Đã có bet. Tố lên theo mục 6 |
| `ALL_IN` | Đẩy hết stack. Có thể là call all-in, bet all-in, hoặc raise all-in |

Vòng kết thúc khi mọi người còn trong ván đã hành động ít nhất một lần **và** số xu đã bỏ trên vòng đó bằng nhau, trừ người all-in với số thấp hơn.

Nếu mọi người trừ một người fold: người còn lại thắng pot ngay, không cần mở bài.

## 6. Min-Raise

Gọi trên một vòng:

- `C` = mức cược cao nhất hiện tại trên vòng. Pre-flop, trước mọi raise, `C = BB` đã post.
- `R` = bước tố đủ gần nhất. Đầu vòng, `R = BB`.

Luật:

1. Raise hợp lệ phải đưa tổng cược của người tố lên vòng này lên ít nhất `C + R`.
2. Sau một raise đủ, `R` trở thành phần tăng mới: `R = mức_mới - C_cũ`.
3. Bet đầu tiên trên Flop/Turn/River phải `>= BB`, trừ all-in.
4. Không được raise nếu đã all-in hoặc không còn stack.

Ví dụ `NL20`, BB = 20:

- Pre-flop chưa ai tố: `C = 20`, `R = 20`. Raise tối thiểu lên **40**.
- A tố lên 60. Bước tăng = 40. Raise tiếp theo tối thiểu lên **100**.
- B tố lên 100. Raise tiếp theo tối thiểu lên **140**.

### 6.1 All-in và bước tố thiếu

- All-in để call: hợp lệ dù stack nhỏ hơn số còn thiếu. Người đó chỉ tranh pot đến mức mình bỏ.
- All-in raise mà mức tăng `< R`: đây là **raise thiếu**.
- Raise thiếu **không** mở lại quyền raise cho người đã hành động trong vòng. Những người đó chỉ được call phần tăng thêm hoặc fold.
- Người chưa hành động vẫn được raise đủ trên mức mới.
- Nếu nhiều all-in thiếu liên tiếp làm tổng mức tăng so với `C` lúc bắt đầu chuỗi `>= R`, quyền raise được mở lại như một raise đủ. `R` mới bằng tổng mức tăng đó.

Ví dụ: `C = 100`, `R = 40`. A all-in lên 120 (tăng 20, thiếu). B đã call 100 trước đó chỉ được call thêm 20 hoặc fold. D chưa hành động được raise lên ít nhất 160.

## 7. All-in, main pot, side pot

Khi một hoặc nhiều người all-in với mức bỏ khác nhau:

1. Sắp các mức all-in tăng dần.
2. Main pot = tổng phần mỗi người đóng góp tới mức all-in thấp nhất. Mọi người đã bỏ tới mức đó đều được tranh main pot, kể cả người fold — xu của người fold vẫn nằm trong pot, người fold không được nhận.
3. Side pot tiếp theo = phần đóng góp vượt mức trước, chỉ những người đã bỏ tới mức đó mới được tranh.
4. Phần cược không ai theo được hoàn ngay cho người đã bỏ phần dư, trước khi chia pot.

Người thắng từng pot là tay mạnh nhất trong những người được tranh pot đó.

Hòa: chia đều số xu của pot đó. Xu dư không chia hết: phát từng 1 xu cho người thắng, bắt đầu từ người thắng đầu tiên bên trái nút Dealer, đi theo chiều kim đồng hồ.

## 8. Showdown

- So 5 lá mạnh nhất từ 7 lá (2 tẩy + 5 chung).
- Hạng từ cao xuống thấp: Royal Flush, Straight Flush, Four of a Kind, Full House, Flush, Straight, Three of a Kind, Two Pair, One Pair, High Card.
- Sảnh `A-2-3-4-5` hợp lệ, Át thấp. Sảnh `Q-K-A-2-3` không hợp lệ.
- Cùng hạng: so kicker theo luật Texas Hold'em chuẩn.
- Người còn trong ván phải mở bài nếu còn ít nhất một đối thủ chưa fold. Không muck khi còn tranh pot, để lịch sử ván đủ dữ liệu.
- Người thắng không cần mở nếu mọi người khác đã fold.

## 9. Rake và rake cap

Chỉ thu khi ván đã chia **Flop**. Ván kết thúc Pre-flop: rake = 0.

Công thức:

```text
pot_rakeable = tổng pot sau khi hoàn phần không ai theo
rake = min(floor(pot_rakeable × 5 / 100), rake_cap)
```

`rake_cap` lấy từ bảng mức bàn mục 2.

Thứ tự settlement:

1. Hoàn phần cược không ai theo.
2. Tính rake trên tổng các pot.
3. Trừ rake từ các pot, bắt đầu từ main pot, rồi side pot theo thứ tự tạo. Không trừ quá số xu của pot.
4. Ghi rake: nguồn pot Locked → `FEE`.
5. Chia phần còn lại cho người thắng.

Ví dụ `NL20`, pot 800 sau Flop: `floor(800 × 0.05) = 40`, cap 50, rake = 40. Pot 2.000: 5% = 100, cap 50, rake = 50.

Không thu rake từ người fold riêng. Rake lấy từ pot.

## 10. Đồng hồ hành động và time-bank

- Mỗi lượt có **15 giây** suy nghĩ. Hết 15 giây thì bắt đầu trừ time-bank, từng giây.
- Mỗi người khi ngồi vào bàn nhận **30 giây** time-bank.
- Sau mỗi **10 ván** đã được chia bài cho người đó, cộng **5 giây** time-bank, tối đa 30.
- Hết cả 15 giây và time-bank: nếu `CHECK` hợp lệ thì auto-check; ngược lại auto-fold.
- Mất kết nối: đồng hồ vẫn chạy. Reconnect nhận lại state bàn, không cộng thêm giờ.
- Hai lần timeout liên tiếp trên hai ván: chuyển sit-out từ ván sau.
- Sit-out: không chia bài, không post blind. Nút và blind bỏ qua ghế đó. Muốn vào lại: ngồi active và chờ BB như người mới.

Pre-action (`Check/Fold`) được phép. Khi tới lượt, nếu pre-action còn hợp lệ thì thực hiện ngay; nếu không còn hợp lệ thì hủy pre-action và mở lại đồng hồ 15 giây.

## 11. Tay bài và thứ tự so

Át đứng trên King khi so High Card, Pair, và sảnh thường. Át đứng dưới 2 trong sảnh bánh xe `A-2-3-4-5`.

Chất không dùng để phá hòa. Hai tay cùng hạng và cùng kicker thì hòa.

## 12. Hạch toán

1. Buy-in / re-buy: `LOCK`.
2. Trong ván, stack giảm là phần Locked đang nằm trên bàn. Worker giữ stack; Ledger giữ tổng Locked của user trên bàn đó.
3. Kết thúc ván: chuyển phần thua từ Locked người thua sang Available người thắng bằng `PVP_TRANSFER` theo từng người thắng, sau khi đã tách rake.
4. Rake: Locked nguồn pot → `FEE`.
5. Đứng dậy: `REFUND` phần Locked còn lại.

Idempotency gợi ý:

- `poker:buyin:{table_id}:{user_id}:{seq}`
- `poker:settle:{hand_id}:{user_id}`
- `poker:rake:{hand_id}`
- `poker:cashout:{table_id}:{user_id}:{seq}`

## 13. Edge cases bắt buộc

| Tình huống | Xử lý |
|---|---|
| 2 người, một người fold pre-flop | Người còn lại thắng. Rake 0 |
| BB all-in thiếu BB | Post hết. Người khác vẫn tố trên mức BB danh nghĩa nếu còn quyền |
| 3 người all-in 100 / 250 / 400 | Main pot mức 100 × số người đã bỏ tới 100; side pot theo lớp 250 và 400 |
| Hòa main pot, một người thắng side pot | Chia riêng từng pot |
| Xu dư khi hòa | 1 xu lần lượt từ trái nút Dealer |
| Raise thiếu | Người đã hành động không được re-raise |
| Hai all-in thiếu cộng lại đủ `R` | Mở lại quyền raise |
| Timeout, được check | Auto-check |
| Timeout, đang bị tố | Auto-fold |
| Rời bàn giữa ván | Từ chối. Giữ ghế đến hết ván |
| Flop chưa chia | Rake 0 dù pot lớn |
| Pot 2.000 ở `NL20` | Rake 50 vì chạm cap |
| Heads-up | Dealer = SB, SB nói trước pre-flop |

## 14. Việc tài liệu này không làm

- Hand evaluator: PK-T03. Cài đặt: [`docs/poker-eval.md`](../poker-eval.md).
- Chia pot: PK-T04. Cài đặt: [`docs/poker-pots.md`](../poker-pots.md).
- FSM bàn: PK-T05.
- Validate hành động: PK-T06.
- Buy-in runtime, time-bank runtime: PK-T07.
- Sảnh, hand history, cảnh báo trùng IP: PK-T08.
