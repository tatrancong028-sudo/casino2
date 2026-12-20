# TL-T04 — Tới trắng, chặt chồng, thối và cóng

Module: [`packages/shared/src/tien-len-rules.ts`](../packages/shared/src/tien-len-rules.ts). Luật lấy từ [`docs/games/tien-len.md`](games/tien-len.md). Tổ hợp và so chất dùng lại combo validator TL-T03. Chất `Cơ > Rô > Chuồn > Bích`.

Xu ảo. `M` là mức bàn. Không có tiền thật.

## 1. Tới trắng

`detectInstantWin` và `checkInstantWinsAfterDeal` chạy ngay sau chia 13 lá, trước lượt đầu.

Hạng từ cao xuống thấp: Sảnh rồng đồng hoa, Sảnh rồng, Sáu đôi, Năm đôi thông, Tứ quý heo, Đồng màu, Bốn sám cô, Tứ quý 3. Tứ quý 3 tính ở mọi ván.

Nhiều người tới trắng: hạng cao hơn thắng. Cùng hạng: lá cao nhất trên tay, chất theo mục trên.

Người thua trả `26 × M` cộng thối heo và thối hàng trên cả 13 lá. Không cộng cóng thêm. Không có vòng chặt.

## 2. Chặt và chặt chồng

`evaluatePlay` dùng `identifyCombo` / so cùng loại của TL-T03, rồi áp bảng chặt mục 5.1.

- Một heo: ba đôi thông, tứ quý, hoặc bốn đôi thông
- Đôi heo: tứ quý hoặc bốn đôi thông. Ba đôi thông không chặt đôi heo
- Hàng chặt chỉ bị chặt chồng bởi hàng mạnh hơn theo bảng
- Heo đơn hoặc đôi heo không chặt hàng

`recordChop` mở hoặc nối chuỗi. `settleChopChain` trả khi vòng kết thúc: người đầu chuỗi trả tổng hệ số mục 5.3 cho người chặt cuối. Người giữa chuỗi không nhận xu chặt.

Ví dụ: A đánh `2 Cơ`. B chặt ba đôi thông (`6 × M`). C chặt chồng tứ quý (`6 × M`). A trả C `12 × M`.

## 3. Thối, cóng, phạt lá

`scoreLoser` tính một người thua:

```text
tra_cho_nhat = phat_la + thoi_heo + thoi_hang
```

- Không cóng: `phat_la = so_la_con × M`
- Cóng (chưa đánh nước nào): `phat_la = 26 × M`, vẫn thối trên 13 lá
- Đã đánh ít nhất một nước thì không cóng

Thối heo: `2 Bích` / `2 Chuồn` = `3 × M`, `2 Rô` / `2 Cơ` = `6 × M`.

Thối hàng, từ hàng lớn xuống, mỗi lá một hàng: bốn đôi thông `8 × M`, ba đôi thông `6 × M`, tứ quý `4 × M`, sám `2 × M`, đôi `1 × M`. Tứ quý còn nguyên không tách thành đôi. Sảnh và rác không thối hàng.

## 4. Test

`packages/shared/test/tien-len-rules.test.ts`: từng hạng tới trắng ngay sau chia, so hạng khi nhiều người tới trắng, bảng chặt, chuỗi chặt trả người chặt cuối, thối heo, thối hàng tứ quý, cóng, và thua tới trắng.
