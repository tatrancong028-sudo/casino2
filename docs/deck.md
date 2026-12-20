# CORE-T29 — Bộ bài Tây chuẩn (Deck 52 & 36 lá, Fisher-Yates)

Module dùng chung: [`packages/shared/src/deck.ts`](../packages/shared/src/deck.ts). Phụ thuộc CSPRNG của CORE-T26.

Xu ảo. Thứ tự bài do server xào. Client không chọn thứ tự.

## 1. Bộ bài

| Bộ | Số lá | Hạng | Dùng cho |
|---|---:|---|---|
| Chuẩn 52 | 52 | `A, 2..10, J, Q, K` × 4 chất | Tiến Lên, Poker, Baccarat |
| Ba Cây 36 | 36 | `A, 2..9` × 4 chất. Không có `10, J, Q, K` | Ba Cây |

Chất: `clubs` / `c` Chuồn, `diamonds` / `d` Rô, `hearts` / `h` Cơ, `spades` / `s` Bích.

`Card.code` khớp file design: `as`, `10h`, `kd`.

## 2. Fisher-Yates và CSPRNG

`fisherYatesShuffle` chạy Durstenfeld: với `i` từ `n-1` xuống `1`, chọn `j` trong `[0, i]` rồi đổi chỗ.

Chỉ số `j` lấy từ `csprngInt` (`crypto.randomInt`). Không dùng `Math.random`.

`Deck.shuffle()` dựng lại bộ bài đầy đủ rồi xào. `Shoe.reshuffle()` ghép `deckCount` bộ 52 lá rồi xào.

## 3. Chia bài

`Deck.deal(n)` và `Shoe.deal(n)` lấy `n` lá từ đỉnh phần còn lại, giảm `remaining`, tăng `dealtCount`. Hết bài thì ném lỗi. Không tự trộn shoe mới giữa lúc đang chia.

## 4. Shoe Baccarat

Mặc định khớp [`docs/games/baccarat.md`](games/baccarat.md):

- 8 bộ × 52 = **416 lá**
- Cut khi còn **14 lá trở xuống**
- Ván đã bắt đầu vẫn chia hết, kể cả khi phải lấy lá trong 14 lá cuối
- Trước ván mới: `needsReshuffle()` đúng khi hết bài **hoặc** đã tới cut. `reshuffleIfNeeded()` dựng shoe mới

Đốt bài sau xào và đổi shoe khi tới Cut Card thuộc BC-T03: [`docs/baccarat-shoe.md`](baccarat-shoe.md).

## 5. Test

`packages/shared/test/deck.test.ts`: kích thước 52 và 36, Fisher-Yates gọi RNG đúng `n-1` lần, shuffle không gọi `Math.random`, chia bài, shoe 416 lá, cut 14, hết shoe.
