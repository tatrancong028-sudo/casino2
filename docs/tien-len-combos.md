# TL-T03 — Combo Validator Tiến Lên

Module: [`packages/shared/src/tien-len-combos.ts`](../packages/shared/src/tien-len-combos.ts). Luật lấy từ [`docs/games/tien-len.md`](games/tien-len.md). Lá bài dùng bộ 52 lá CORE-T29.

Xu ảo. Combo validator chỉ nhận diện tổ hợp và so sánh cùng loại. Chặt heo, chặt chồng, tới trắng, thối, và cóng nằm ở [`docs/tien-len-rules.md`](tien-len-rules.md).

## 1. Hạng và chất

Hạng thấp đến cao: `3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2`.

Chất thấp đến cao: `Bích < Chuồn < Rô < Cơ`. Tức là `Cơ > Rô > Chuồn > Bích`.

Lá mạnh nhất: `2 Cơ`. Lá yếu nhất: `3 Bích`. Cùng hạng thì chất cao hơn thắng.

## 2. Tổ hợp nhận diện

| Tổ hợp | Điều kiện |
|---|---|
| Rác | 1 lá |
| Đôi | 2 lá cùng hạng |
| Sám | 3 lá cùng hạng |
| Sảnh | Từ 3 lá liên tiếp, không chứa 2. `A` chỉ đứng sau `K`. `10-J-Q-K-A` hợp lệ. `A-2-3` và `Q-K-A-2` không hợp lệ. Sảnh đồng chất vẫn là sảnh thường |
| Ba đôi thông | 3 đôi hạng liên tiếp, không chứa 2 |
| Tứ quý | 4 lá cùng hạng |
| Bốn đôi thông | 4 đôi hạng liên tiếp, không chứa 2 |

Năm đôi thông không phải nước đánh. Lá trùng, tập rỗng, và bộ không khớp bảng trên bị từ chối.

## 3. So sánh

Chỉ so tổ hợp cùng loại và cùng số lá.

- Rác: lá cao hơn thắng
- Đôi: hạng cao hơn thắng. Cùng hạng: đôi có lá chất cao hơn thắng
- Sám, Tứ quý: hạng cao hơn thắng
- Sảnh: sảnh dài hơn không đè sảnh ngắn hơn. Cùng độ dài: lá cuối cao hơn thắng. Cùng lá cuối: chất lá cuối cao hơn thắng
- Ba / bốn đôi thông: đôi cuối cao hơn thắng

`identifyCombo` trả `null` khi không hợp lệ. `compareCombos` trả `null` khi khác loại hoặc khác số lá. `comboBeats` đúng khi nước sau cùng loại, cùng số lá, và mạnh hơn.

## 4. Test

`packages/shared/test/tien-len-combos.test.ts`: hạng, chất, từng loại tổ hợp, sảnh/đôi thông chứa 2, so Rác/Đôi theo chất, so Sảnh cùng độ dài, so đôi thông theo đôi cuối.
