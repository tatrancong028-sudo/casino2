# 3C-T01 — Đặc tả luật Ba Cây

Game đối kháng xu ảo, bàn 2–8 ghế, một Chương. Không có tiền thật.

Tài liệu này chốt so chất `Rô > Cơ > Chuồn > Bích`, `A Rô` lớn nhất, giới hạn tổng cược theo số dư Chương, và luật 10 điểm. Backend 3C-T03 đến 3C-T06 bám theo đây.

## 1. Phạm vi đã chốt

| Hạng mục | Luật đã chọn |
|---|---|
| Bộ bài | 36 lá: `A,2,3,4,5,6,7,8,9` × 4 chất. Không có `10, J, Q, K` |
| Điểm | Tổng giá trị 3 lá modulo 10. Dư 0 tính là **10 điểm** |
| 10 điểm ăn x2 | **Có**. Cửa thắng với 10 điểm, không phải Sáp, hệ số **2** |
| Sáp | Ba lá cùng hạng. Hệ số **3**. Sáp thắng mọi bài không phải Sáp |
| So chất | `Rô > Cơ > Chuồn > Bích` |
| Lá lớn nhất bộ bài | **`A Rô`** |
| Trần cược | Tổng trách nhiệm tối đa của Chương `<=` số dư Locked của Chương |
| Gà | Người cao nhất bàn ăn cả quỹ gà |
| Phí | 2% quỹ gà, làm tròn xuống. Cửa chính và biên không thu phí |

## 2. Giá trị lá và điểm

Giá trị tính điểm: `A = 1`, `2..9` = mặt số.

```text
tong = gia_tri(la1) + gia_tri(la2) + gia_tri(la3)
diem = tong % 10
nếu diem = 0 thì diem = 10
```

Ví dụ: `9 + 9 + 2 = 20` → 10 điểm. `A + A + A = 3` → 3 điểm, nhưng bài này là Sáp Át.

Sáp không đổi điểm số. Sáp là hạng riêng, đứng trên mọi bài không Sáp.

Thứ tự Sáp: `AAA > 999 > 888 > 777 > 666 > 555 > 444 > 333 > 222`.

## 3. So bài

So hai bài theo thứ tự:

1. Sáp thắng không Sáp.
2. Hai Sáp: Sáp hạng cao hơn thắng.
3. Không Sáp: điểm cao hơn thắng. 10 điểm cao nhất, rồi 9, ..., 1.
4. Cùng điểm, không Sáp: so **lá mạnh nhất** của mỗi bài.
5. Lá mạnh nhất vẫn bằng nhau: so lá mạnh thứ hai, rồi lá mạnh thứ ba.
6. Ba lá giống hệt nhau về hạng và chất: không xảy ra vì mỗi lá chỉ có một bản trong bộ 36.

Lá mạnh nhất chọn như sau:

- Hạng lá khi so bài: `A > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2`. Át cao hơn 9 khi so lá, dù Át chỉ tính 1 điểm.
- Cùng hạng: chất `Rô > Cơ > Chuồn > Bích`.

Vì vậy `A Rô` mạnh hơn mọi lá khác. `A Cơ` mạnh hơn `9 Rô`. `9 Rô` mạnh hơn `9 Cơ`.

Ví dụ cùng 8 điểm:

- Bài `A Rô, 3 Bích, 4 Chuồn` mạnh hơn bài `9 Rô, 8 Cơ, A Bích` vì lá mạnh nhất `A Rô` > `A Bích`.
- Bài `9 Rô, 2 Cơ, 7 Bích` mạnh hơn bài `9 Cơ, 8 Rô, A Bích` vì `9 Rô` > `9 Cơ`.

Hòa hoàn toàn: hoàn cược cửa đó. Không có nhà cái thắng khi hòa.

## 4. Chương

- Mỗi ván có đúng một Chương.
- Ván đầu: ghế đủ điều kiện có chỉ số nhỏ nhất làm Chương.
- Min Locked để giữ Chương: `40 × min_cuoc` của bàn.
- Giữa hai ván, Chương được **bán chương** cho người khác đủ min Locked. Người mua làm Chương từ ván sau.
- Sau settlement, nếu Locked của Chương `< min`, Chương có 10 giây để nạp đủ. Không nạp thì mất quyền. Quyền chuyển cho ghế đủ min tiếp theo theo chiều kim đồng hồ.
- Nếu một người cửa thắng Chương bằng 10 điểm hoặc Sáp, người đó được quyền xin làm Chương ván sau. Nhiều người đủ điều kiện: chọn người thắng hệ số cao hơn; cùng hệ số thì ghế gần Chương hơn theo chiều kim đồng hồ. Người được quyền có 10 giây để nhận. Không nhận thì Chương cũ giữ quyền nếu vẫn đủ min.

Thoát bàn:

- Người cửa thoát **trước khi chia**: hoàn cược đã Lock của người đó, hủy lời mời biên liên quan.
- Người cửa thoát **sau khi chia**: xử thua cửa chính hệ số 1, không lật bài để tránh lợi thế nhìn bài. Cược biên của người đó hủy, hoàn cả hai phía.
- Chương thoát **trước khi chia**: hủy ván, hoàn mọi Lock của ván.
- Chương thoát **sau khi chia**: hủy ván, hoàn mọi Lock của ván. Không ép người khác làm Chương giữa ván.

## 5. Mức bàn và loại cược

| Mã bàn | Min cược chính | Max cược chính mỗi cửa | Gà mỗi người |
|---|---:|---:|---:|
| `3C10` | 10 | 1.000 | 10 |
| `3C50` | 50 | 5.000 | 50 |
| `3C100` | 100 | 10.000 | 100 |

Ba loại xu trong một ván:

1. **Cược chính**: người cửa đặt với Chương.
2. **Cược biên**: hai người cửa mời nhau, Chương không chịu trách nhiệm.
3. **Gà**: mỗi người đang chơi, kể cả Chương, góp đúng mức gà của bàn nếu muốn vào quỹ. Không góp thì không tranh gà, vẫn đánh cửa chính.

## 6. Giới hạn tổng cược theo số dư Chương

Chương phải trả được trường hợp xấu nhất trên **cửa chính**. Hệ số xấu nhất là Sáp, hệ số 3.

Gọi:

- `L` = Locked của Chương lúc đóng cược.
- `B_i` = cược chính của người cửa `i`.
- `G` = mức gà Chương đã góp. Gà đã chuyển vào quỹ riêng, không còn nằm trong `L` dùng để trả cửa chính.

Điều kiện nhận cược:

```text
sum(B_i × 3) <= L
```

Khi một người đặt hoặc tăng `B_i`, worker kiểm tra tổng mới. Vượt thì từ chối lệnh đó. Không cắt một phần cược.

Người cửa phải Lock `3 × B_i` khi đặt cược chính. Người nhận biên phải Lock `3 × B` của cặp biên. Như vậy người thua luôn đủ Locked để trả hệ số 3.

Hệ quả: Chương không bao giờ thiếu xu để trả Sáp x3 cho mọi cửa chính đã nhận.

Cược biên không tính vào trần Chương. Quỹ gà không tính vào trần Chương.

Nếu `L < 3 × min_cuoc`, bàn không mở cược. Chương phải nạp hoặc nhường quyền.

## 7. Hệ số thắng thua cửa chính và biên

Sau khi so bài mục 3:

| Kết quả người thắng | Hệ số | Người thua trả |
|---|---:|---|
| Thắng thường, điểm 1–9, không Sáp | 1 | `1 × B` |
| Thắng với 10 điểm, không Sáp | 2 | `2 × B` |
| Thắng với Sáp | 3 | `3 × B` |
| Hòa bài | 0 | hoàn phần đã Lock của cửa đó |

`B` là cược chính hoặc cược biên của cặp đó.

Luật 10 điểm đã chốt: **có ăn x2**. Chỉ nhân khi **người thắng** có 10 điểm. Người thua có 10 điểm không làm tăng hệ số. Chương 10 điểm thắng người cửa 8 điểm: người cửa trả `2 × B`. Người cửa 10 điểm thắng Chương 9 điểm: Chương trả `2 × B`.

Cả hai cùng 10 điểm: so lá mạnh nhất. Người thắng vẫn nhận hệ số 2 vì người thắng có 10 điểm.

Sáp thắng 10 điểm: hệ số 3, không dùng hệ số 2.

Cược biên dùng cùng bảng hệ số, lấy `B` của cặp biên. Hai người biên tự chịu. Chương không bù biên.

## 8. Gà

- Quỹ gà = tổng mức gà của những người đã góp.
- Sau khi mở bài, so bài mọi người đã góp gà, kể cả Chương.
- Người có bài cao nhất duy nhất nhận cả quỹ.
- Hòa bài cao nhất: chia đều quỹ cho những người đồng hạng. Xu dư 1 lần lượt cho ghế đồng hạng gần Chương nhất theo chiều kim đồng hồ. Nếu Chương đồng hạng, Chương nhận xu dư đầu tiên.
- Phí gà: `floor(quy_ga × 2 / 100)` chuyển `FEE`. Phần còn lại mới chia.
- Người không góp gà không nhận gà, kể cả khi bài cao nhất bàn.

## 9. Vòng đời ván

| Pha | Thời lượng | Việc |
|---|---:|---|
| `ASSIGN_CHUONG` | tối đa 10 giây | Giữ hoặc chuyển Chương theo mục 4 |
| `BETTING` | 15 giây | Cược chính, mời/nhận biên, góp gà. Mọi khoản phải Lock |
| `DEALING` | tối đa 8 giây | Chia 3 lá mỗi người đang chơi |
| `FLIP` | 10 giây | Mở bài |
| `SETTLEMENT` | 8 giây | Trả cửa chính, biên, gà |

Đóng `BETTING` thì kiểm tra lại trần Chương. Nếu vì thứ tự lệnh mà tổng vượt, hủy các lệnh cược chính đến sau cùng cho đến khi tổng hợp lệ, hoàn Lock các lệnh bị hủy.

Mời biên: người nhận có đến hết `BETTING` để chấp nhận. Hết giờ thì lời mời hết hạn. Cả hai bên chỉ `LOCK` `3 × B` khi người nhận chấp nhận.

## 10. Hạch toán

1. Ngồi bàn: Lock tối thiểu bằng min Chương nếu xin làm Chương, hoặc `10 × min_cuoc` nếu chỉ chơi cửa.
2. Cược chính: người cửa `LOCK` `3 × B`. Biên: mỗi bên `LOCK` `3 × B`. Gà: `LOCK` đúng mức gà.
3. Cửa chính người cửa thắng, hệ số `k`: `REFUND` `3 × B` cho người cửa, rồi `PVP_TRANSFER` `k × B` từ Locked Chương sang Available người cửa.
4. Cửa chính Chương thắng, hệ số `k`: `PVP_TRANSFER` `k × B` từ Locked người cửa sang Available Chương, rồi `REFUND` `(3 − k) × B` cho người cửa.
5. Hòa: `REFUND` `3 × B` cho người cửa. Locked bảo chứng của Chương giữ nguyên trên bàn.
6. Biên: chuyển `k × B` từ Locked người thua sang Available người thắng, hoàn phần Lock còn lại của cả hai bên.
7. Gà: Locked người góp vào quỹ; phí sang `FEE`; phần còn lại sang Available người thắng gà.
8. Chương đứng dậy giữa hai ván: `REFUND` Locked còn lại.

Cách giữ bảo chứng Chương: khi nhận cược, không chuyển `B` của Chương. Chỉ kiểm tra `sum(B_i × 3) <= L`. Khi Chương thua, chuyển từ Locked Chương. Khi Chương thắng, nhận từ Locked người cửa. `L` không gồm phần đã Lock cho gà.

Idempotency:

- `bacay:lock:{hand_id}:{user_id}:{bet_seq}`
- `bacay:settle:{hand_id}:{user_id}`
- `bacay:ga:{hand_id}`

## 11. Edge cases bắt buộc

| Tình huống | Xử lý |
|---|---|
| Cùng 9 điểm, một bài có `A Rô` | Bài có `A Rô` thắng |
| Cùng 9 điểm, `9 Rô` đối `9 Cơ` | `9 Rô` thắng |
| Người thắng 10 điểm | Trả hệ số 2 |
| Người thắng Sáp | Trả hệ số 3 |
| Cả hai 10 điểm, khác lá mạnh nhất | Người lá mạnh hơn thắng, hệ số 2 |
| Hòa hoàn toàn | Hoàn cược, hệ số 0 |
| Cược chính làm `sum(B_i × 3) > L` | Từ chối lệnh |
| Chương hết xu dưới min sau ván | Nạp trong 10 giây hoặc chuyển Chương |
| Chương thoát sau chia | Hủy ván, hoàn toàn bộ |
| Người cửa thoát sau chia | Thua hệ số 1, hủy biên |
| Hai người hòa gà | Chia đều, xu dư theo mục 8 |
| Gà 100 xu, phí 2% | Phí 2, còn 98 để trả |

## 12. Việc tài liệu này không làm

- Engine tính điểm: 3C-T03.
- Luân chuyển Chương runtime: 3C-T04.
- FSM, cược biên, quỹ gà: 3C-T05.
- Settlement runtime: 3C-T06.
