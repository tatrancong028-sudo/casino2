# PK-T05 — FSM Bàn Poker

`game_code`: `poker`. Xu ảo. Ghế lấy từ Room Manager CORE-T28 đã kiểm. Luật bàn: [`docs/games/poker.md`](games/poker.md).

Task này làm FSM bàn: nút Dealer, blinds, chia bài, thứ tự hành động, các vòng Pre-flop → Showdown, và kết thúc vòng cược khi cân bằng.

## 1. Pha bàn

```text
WAITING -> BLINDS -> PREFLOP -> FLOP -> TURN -> RIVER -> SHOWDOWN
```

`startHand` đọc bàn Poker từ `createRoomManager`, xoay nút, thu SB/BB, xáo bộ bài `Deck.standard52()` của CORE-T29, chia 2 lá tẩy cho mỗi người, rồi vào `PREFLOP`. Mỗi `act` chỉ nhận lệnh đúng lượt. Khi mọi người còn trong ván đã hành động và mức bỏ trên vòng bằng nhau (trừ all-in thấp hơn), vòng đóng và máy sang phố kế.

Mức bàn CORE-T28 `stakeXu` là BB. SB = `max(1, floor(stakeXu / 2))`. Stack mặc định `40 × BB` cho đến khi PK-T07 làm buy-in.

## 2. Nút, blind, thứ tự

- Ván đầu: nút ở ghế đủ chip có chỉ số nhỏ nhất.
- Ván sau: nút sang ghế đủ chip kế tiếp theo chiều kim đồng hồ.
- Từ 3 người: SB trái nút, BB trái SB, Pre-flop nói từ trái BB, post-flop nói từ trái nút.
- Heads-up: nút đồng thời là SB, SB nói trước Pre-flop, BB nói trước post-flop.

## 3. Chia bài và quyền xem

Mỗi người trong ván nhận 2 lá tẩy, chia từng lá theo chiều kim đồng hồ bắt đầu từ ghế trái nút. Bộ bài còn lại không nằm trong snapshot công khai.

Mở Flop, Turn, River: đốt 1 lá rồi chia 3 / 1 / 1. Lá đốt không mở. `getState()` công khai chỉ có `board` (0, 3, 4, rồi 5 lá). Không có lá tẩy của người khác và không có bộ bài chưa chia.

`getSeatView(roomId, userId)` trả snapshot công khai kèm đúng 2 lá tẩy của ghế đó.

Showdown còn từ 2 người: snapshot công khai mở lá tẩy của người chưa fold. Thắng vì mọi đối thủ fold thì không bắt buộc mở bài.

## 4. Việc task này chưa làm

- Side pot / split pot: PK-T04
- Validate Fold/Check/Call/Bet/Raise/All-in và Min-Raise: PK-T06
- Buy-in, time-bank, auto-fold: PK-T07
