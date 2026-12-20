# 3C-T03 — Bộ máy tính điểm Ba Cây

Module dùng chung: [`packages/shared/src/ba-cay.ts`](../packages/shared/src/ba-cay.ts). Luật bám [`docs/games/ba-cay.md`](games/ba-cay.md). Bộ bài 36 lá lấy từ [`docs/deck.md`](deck.md).

Xu ảo. Engine chỉ tính điểm và so bài. Hệ số trả cửa, Chương, biên, và gà thuộc 3C-T04 đến 3C-T06.

## 1. Bộ bài

Ba Cây dùng 36 lá: `A,2,3,4,5,6,7,8,9` × 4 chất. Lá `10`, `J`, `Q`, `K` bị từ chối.

Chất khi so bài: `Rô > Cơ > Chuồn > Bích` (`diamonds > hearts > clubs > spades`).

## 2. Điểm

Giá trị tính điểm: `A = 1`, `2..9` = mặt số.

```text
tong = gia_tri(la1) + gia_tri(la2) + gia_tri(la3)
diem = tong % 10
nếu diem = 0 thì diem = 10
```

10 điểm cao nhất, rồi 9, ..., 1. Sáp không đổi số điểm.

Ví dụ: `9 + 9 + 2 = 20` → 10 điểm. `A + A + A = 3` → 3 điểm và là Sáp Át.

## 3. So bài

1. Sáp thắng không Sáp.
2. Hai Sáp: `AAA > 999 > 888 > 777 > 666 > 555 > 444 > 333 > 222`.
3. Không Sáp: điểm cao hơn thắng.
4. Cùng điểm: so lá mạnh nhất, rồi lá mạnh thứ hai, rồi lá mạnh thứ ba.
5. Hòa khi ba lá cùng hạng và cùng chất theo thứ tự mạnh. Mỗi lá chỉ có một bản trong bộ 36.

Lá mạnh:

- Hạng: `A > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2`. Át cao hơn 9 khi so lá.
- Cùng hạng: `Rô > Cơ > Chuồn > Bích`.

Vì vậy `A Rô` mạnh hơn mọi lá khác. `A Cơ` mạnh hơn `9 Rô`. `9 Rô` mạnh hơn `9 Cơ`.

`compareBaCayHands` trả số dương khi bài trái thắng, số âm khi bài phải thắng, `0` khi hòa.

## 4. Test

`packages/shared/test/ba-cay.test.ts`: tổng `% 10`, 10 cao nhất, thứ tự chất, `A Rô` và `9 Rô` khi cùng điểm, Sáp, từ chối lá ngoài bộ 36.
