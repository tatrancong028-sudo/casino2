# PK-T03 — Đánh giá tay bài 7 lá

Module: [`packages/shared/src/poker-eval.ts`](../packages/shared/src/poker-eval.ts). Dùng bộ bài 52 lá của CORE-T29. Xu ảo.

Texas Hold'em so **5 lá mạnh nhất từ 7 lá** (2 tẩy + 5 chung). Luật hạng bài lấy từ [`docs/games/poker.md`](games/poker.md).

## 1. Mười hạng

Từ cao xuống thấp:

| Hạng | Mã | So kicker |
|---|---|---|
| Royal Flush | `royal-flush` | Luôn Át cao. Hai royal flush thì hòa |
| Straight Flush | `straight-flush` | Lá cao của sảnh. Sảnh thép `A-2-3-4-5` là 5 |
| Four of a Kind | `four-of-a-kind` | Tứ quý, rồi kicker |
| Full House | `full-house` | Sám trước, đôi sau |
| Flush | `flush` | 5 lá thùng từ cao xuống thấp |
| Straight | `straight` | Lá cao của sảnh |
| Three of a Kind | `three-of-a-kind` | Sám, rồi 2 kicker |
| Two Pair | `two-pair` | Đôi cao, đôi thấp, kicker |
| One Pair | `one-pair` | Đôi, rồi 3 kicker |
| High Card | `high-card` | 5 lá từ cao xuống thấp |

Chất không phá hòa. Cùng hạng và cùng kicker thì chia pot.

## 2. Sảnh Wheel

`A-2-3-4-5` là sảnh hợp lệ, Át thấp, lá cao = 5.

- Wheel thua sảnh `2-3-4-5-6`.
- `Q-K-A-2-3` không phải sảnh.
- Wheel cùng chất là Straight Flush 5 cao, không phải Royal Flush.

Át vẫn đứng trên King ở High Card, Pair, và sảnh Broadway `10-J-Q-K-A`.

## 3. Thuật toán

Quét 7 lá một lần: đếm hạng, đếm chất, mặt nạ bit hạng.

1. Nếu có từ 5 lá cùng chất: tìm sảnh thùng trên các lá đó.
2. Tứ quý, cù lũ.
3. Thùng thường, lấy 5 lá cao nhất.
4. Sảnh, kể cả wheel.
5. Sám, hai đôi, một đôi, mậu thầu.

Không liệt kê `C(7,5) = 21` tổ hợp. `score` đóng gói hạng và kicker thành một số nguyên; số lớn hơn thắng.

`evaluateSevenCardHand` bắt buộc đúng 7 lá khác nhau của bộ 52.

## 4. Test

`packages/shared/test/poker-eval.test.ts`: đủ 10 hạng, so kicker, wheel, sảnh thép, `Q-K-A-2-3`, hòa khi khác chất, chọn đúng 5 lá từ 7.
