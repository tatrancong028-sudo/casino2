# BC-T03 — Baccarat Shoe Manager

Module: [`packages/shared/src/baccarat-shoe.ts`](../packages/shared/src/baccarat-shoe.ts). Dùng bộ bài và Fisher-Yates của CORE-T29. Luật đốt bài và Cut Card theo [`docs/games/baccarat.md`](games/baccarat.md).

Xu ảo. Thứ tự bài do server xào. Client không chọn thứ tự.

## 1. Shoe

- 8 bộ × 52 = **416 lá**
- Xào bằng `Shoe` / `fisherYatesShuffle` / `csprngInt`. Không dùng `Math.random`
- Sau xào: đốt 1 lá chỉ thị. `B` = `A=1`, `2..9` = mặt số, `10/J/Q/K=10`. Đốt tiếp đúng `B` lá. Các lá đốt không chia cho ván
- Cut Card là mốc đếm, không phải lá chia. Không mở ván mới khi còn **14 lá trở xuống**
- Ván đã bắt đầu vẫn chia hết, kể cả khi lấy lá trong 14 lá cuối
- Sau ván cuối, `endHand()` (hoặc `beginHand()` nếu còn treo) **tự mở shoe mới**: xào lại 416 lá rồi đốt

`Shoe` CORE-T29 vẫn giữ 416 lá chưa đốt. `BaccaratShoeManager` mới áp dụng đốt bài.

## 2. API

| Lệnh | Việc |
|---|---|
| `beginHand()` | Mở ván. Nếu đã tới cut thì đổi shoe trước |
| `deal(n)` / `dealOne()` | Chia từ đỉnh phần còn lại. Tự `beginHand()` nếu chưa mở ván |
| `endHand()` | Đóng ván. Nếu `remaining <= 14` thì đổi shoe, trả `true` |
| `replaceShoe()` | Xào + đốt shoe mới. Không gọi giữa lúc đang chia |
| `burnedCards`, `burnValue`, `remaining`, `shoeSerial` | Trạng thái shoe hiện tại |

## 3. Test

`packages/shared/test/baccarat-shoe.test.ts`: 416 lá, xào CSPRNG, đốt bài, đổi shoe khi tới cut 14.

Rule engine BC-T04 chia ván từ shoe này: [`docs/baccarat-rules.md`](baccarat-rules.md).
