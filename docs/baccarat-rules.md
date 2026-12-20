# BC-T04 — Rule Engine tính điểm và rút lá thứ 3

Module: [`packages/shared/src/baccarat-rules.ts`](../packages/shared/src/baccarat-rules.ts). Luật theo [`docs/games/baccarat.md`](games/baccarat.md). Chia bài dùng shoe BC-T03 [`BaccaratShoeManager`](baccarat-shoe.md).

Xu ảo. Không có tiền thật.

## 1. Điểm

- `A = 1`; `2..9` = mặt số; `10, J, Q, K = 0`
- Điểm cửa = tổng giá trị các lá **modulo 10**
- Natural: hai lá đầu được 8 hoặc 9

Giá trị đốt bài vẫn theo BC-T03 (`10/J/Q/K = 10`). Rule engine không dùng giá trị đó để tính điểm.

## 2. Rút lá thứ 3

Nếu một cửa Natural, không cửa nào rút.

Player, khi không Natural:

| Điểm Player | Hành động |
|---:|---|
| 0–5 | Rút |
| 6–7 | Dừng |

Banker khi Player dừng: rút nếu Banker 0–5, dừng nếu Banker 6–7.

Banker khi Player đã rút, hàng = điểm Banker, cột = lá thứ 3 của Player. `R` rút, `D` dừng:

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

Thứ tự chia: Player, Banker, Player, Banker. Lá thứ 3 nếu có: Player trước, rồi Banker.

## 3. API

| Hàm | Việc |
|---|---|
| `baccaratCardValue` / `baccaratHandScore` | Giá trị lá và điểm cửa |
| `playerDrawsThirdCard` | Ma trận Player 0–5 |
| `bankerDrawsThirdCard` | Banker theo Player dừng hoặc lá thứ 3 |
| `resolveBaccaratHand` | Chia một ván từ hàm `draw` |
| `playBaccaratHand` | Mở ván trên `BaccaratShoeManager`, chia, đóng ván |

Pair, tỷ lệ thưởng, và FSM thuộc BC-T05.

## 4. Test

`packages/shared/test/baccarat-rules.test.ts`: điểm, Natural, Player 0–5, Banker khi Player dừng, toàn bộ ma trận Banker `K × T`, chia từ shoe.
