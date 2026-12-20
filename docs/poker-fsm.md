# PK-T05 — FSM Bàn Poker

`game_code`: `poker`. Xu ảo. Ghế lấy từ Room Manager CORE-T28 đã kiểm. Luật bàn: [`docs/games/poker.md`](games/poker.md).

Task này làm FSM bàn: nút Dealer, blinds, thứ tự hành động, các vòng Pre-flop → Showdown, và kết thúc vòng cược khi cân bằng.

## 1. Pha bàn

```text
WAITING -> BLINDS -> PREFLOP -> FLOP -> TURN -> RIVER -> SHOWDOWN
```

`startHand` đọc bàn Poker từ `createRoomManager`, xoay nút, thu SB/BB, rồi vào `PREFLOP`. Mỗi `act` chỉ nhận lệnh đúng lượt. Khi mọi người còn trong ván đã hành động và mức bỏ trên vòng bằng nhau (trừ all-in thấp hơn), vòng đóng và máy sang phố kế.

Mức bàn CORE-T28 `stakeXu` là BB. SB = `max(1, floor(stakeXu / 2))`. Stack mặc định `40 × BB` cho đến khi PK-T07 làm buy-in.

## 2. Nút, blind, thứ tự

- Ván đầu: nút ở ghế đủ chip có chỉ số nhỏ nhất.
- Ván sau: nút sang ghế đủ chip kế tiếp theo chiều kim đồng hồ.
- Từ 3 người: SB trái nút, BB trái SB, Pre-flop nói từ trái BB, post-flop nói từ trái nút.
- Heads-up: nút đồng thời là SB, SB nói trước Pre-flop, BB nói trước post-flop.

## 3. Việc task này chưa làm

- Side pot / split pot: PK-T04
- Validate Fold/Check/Call/Bet/Raise/All-in và Min-Raise: PK-T06
- Buy-in, time-bank, auto-fold: PK-T07
