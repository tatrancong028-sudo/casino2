# TL-T01 — Đặc tả luật Tiến Lên Miền Nam

Game đối kháng xu ảo, bàn 2–4 người. Không có tiền thật.

Tài liệu này chốt tổ hợp, chặt heo/chặt chồng, tới trắng, thối, cóng, bảng hệ số phạt/thưởng, và luật thoát bàn giữa ván. Backend TL-T03 đến TL-T06 bám theo đây.

## 1. Phạm vi đã chốt

| Hạng mục | Luật đã chọn |
|---|---|
| Biến thể | Tiến Lên Miền Nam |
| Số người | 2, 3 hoặc 4. Mỗi người 13 lá |
| Bộ bài | 52 lá. 2–3 người thì lá dư úp, không dùng trong ván |
| Hạng lá | `3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2` |
| Chất | `Cơ > Rô > Chuồn > Bích` |
| Heo | Lá 2 |
| Kết thúc ván | Dừng ngay khi **một người hết bài**. Người đó Nhất |
| Tới trắng | Kiểm tra ngay sau chia, trước lượt đầu |
| Thoát bàn giữa ván | **Đền bài**. Không bot đánh thay |
| Mất kết nối | Auto-play tối đa 30 giây. Quá 30 giây thì xử lý như thoát bàn |

## 2. Mức bàn

`M` = mức bàn, đơn vị xu nguyên.

| Mã bàn | `M` | Min Available để ngồi |
|---|---:|---:|
| `TL10` | 10 | 800 |
| `TL50` | 50 | 4.000 |
| `TL100` | 100 | 8.000 |
| `TL500` | 500 | 40.000 |

Min Available = `80 × M`, đủ để trả cóng, thối heo, thối hàng và tiền chặt trong một ván xấu. Khi ngồi, Lock `80 × M` từ Available sang Locked. Settlement trừ hoặc cộng trên phần Locked này. Giữa hai ván, nếu Locked `< 80 × M` thì phải nạp thêm cho đủ, hoặc đứng dậy.

## 3. So lá và so tổ hợp

Một lá mạnh hơn khi hạng cao hơn. Cùng hạng thì chất cao hơn. Lá mạnh nhất bộ bài là `2 Cơ`. Lá yếu nhất là `3 Bích`.

Tổ hợp chỉ so với tổ hợp **cùng loại và cùng số lá**, trừ nước chặt.

| Tổ hợp | Điều kiện | Cách so |
|---|---|---|
| Rác | 1 lá | Lá cao hơn thắng |
| Đôi | 2 lá cùng hạng | Đôi hạng cao hơn thắng. Cùng hạng: đôi có lá chất cao hơn thắng |
| Sám cô | 3 lá cùng hạng | Hạng cao hơn thắng |
| Sảnh | Từ 3 lá liên tiếp trở lên, **không chứa 2** | Sảnh dài hơn không đánh đè sảnh ngắn hơn. Cùng độ dài: sảnh có lá cuối cao hơn thắng. Cùng lá cuối: chất lá cuối cao hơn thắng |
| Ba đôi thông | 3 đôi hạng liên tiếp, không chứa 2 | Đôi cuối cao hơn thắng |
| Tứ quý | 4 lá cùng hạng | Hạng cao hơn thắng |
| Bốn đôi thông | 4 đôi hạng liên tiếp, không chứa 2 | Đôi cuối cao hơn thắng |

Luật sảnh:

- `A` chỉ đứng sau `K`. Sảnh `A-2-3` không hợp lệ. Sảnh `Q-K-A-2` không hợp lệ.
- Sảnh `10-J-Q-K-A` hợp lệ.
- Sảnh đồng chất vẫn là sảnh thường. Không có thưởng sảnh đồng chất khi đang đánh.

Đôi thông không chứa 2. `A-A-2-2-3-3` không phải đôi thông. `J-J-Q-Q-K-K` hợp lệ.

## 4. Chia bài và quyền đánh trước

1. Xào 52 lá CSPRNG. Chia lần lượt 13 lá mỗi người đang ngồi ván.
2. Kiểm tra tới trắng theo mục 7. Có tới trắng thì kết thúc, không đánh.
3. Ván đầu của bàn: người giữ `3 Bích` đánh trước. Nước đầu **bắt buộc chứa `3 Bích`**.
4. Nếu `3 Bích` nằm trong lá úp không chia: người giữ lá thấp nhất trong các lá đã chia đánh trước, nước đầu phải chứa lá đó.
5. Ván sau: người Nhất ván trước đánh trước, được ra tổ hợp bất kỳ hợp lệ.

Mỗi lượt 15 giây. Hết giờ:

- Đang được quyền ra bài mới: tự đánh lá rác thấp nhất trên tay.
- Đang phải theo bài: tự bỏ lượt.

Bỏ lượt: người đã bỏ không được đánh lại cho đến khi vòng kết thúc. Vòng kết thúc khi mọi người khác đã bỏ. Người đánh nước cuối của vòng được ra bài mới.

## 5. Theo bài và chặt

Theo bài thường: đánh cùng loại, cùng số lá, và mạnh hơn.

Nước chặt được đánh lên heo hoặc lên hàng chặt, không cần cùng loại với nước đang bàn, theo bảng sau.

### 5.1 Được chặt cái gì

| Nước đang bàn | Ba đôi thông | Tứ quý | Bốn đôi thông |
|---|---|---|---|
| 1 heo | Được | Được | Được |
| Đôi heo | Không | Được | Được |
| Ba đôi thông | Được nếu mạnh hơn | Được | Được |
| Tứ quý | Không | Được nếu hạng cao hơn | Được |
| Bốn đôi thông | Không | Không | Được nếu mạnh hơn |

Heo đơn hoặc đôi heo **không** chặt được hàng. Chỉ hàng chặt mới chặt heo.

### 5.2 Chặt chồng

Sau một nước chặt, nước đó trở thành bài đang bàn. Người khác chỉ được chặt chồng bằng hàng mạnh hơn theo bảng mục 5.1, hoặc bỏ lượt. Không được đánh rác/đôi/sảnh thường lên hàng chặt.

Khi mọi người khác bỏ lượt, người chặt cuối được ra bài mới.

### 5.3 Tiền chặt

Tiền chặt tính theo `M`, trả khi **vòng chặt kết thúc**, không trả giữa chuỗi.

Người nhận: **người chặt cuối**.
Người trả: **người đã đánh heo hoặc hàng bị chặt đầu chuỗi**.

Người chặt giữa chuỗi không nhận và không trả tiền chặt. Quyền nhận chuyển hết cho người chặt cuối.

Hệ số một lần chặt:

| Nước bị chặt | Nước chặt | Người bị chặt đầu chuỗi trả |
|---|---|---|
| 1 heo Bích hoặc 1 heo Chuồn | Ba đôi thông | `3 × M` |
| 1 heo Rô hoặc 1 heo Cơ | Ba đôi thông | `6 × M` |
| 1 heo Bích hoặc 1 heo Chuồn | Tứ quý | `6 × M` |
| 1 heo Rô hoặc 1 heo Cơ | Tứ quý | `9 × M` |
| 1 heo Bích hoặc 1 heo Chuồn | Bốn đôi thông | `6 × M` |
| 1 heo Rô hoặc 1 heo Cơ | Bốn đôi thông | `12 × M` |
| Đôi heo, heo cao nhất của đôi là Bích/Chuồn | Tứ quý | `9 × M` |
| Đôi heo, heo cao nhất của đôi là Rô/Cơ | Tứ quý | `12 × M` |
| Đôi heo, heo cao nhất của đôi là Bích/Chuồn | Bốn đôi thông | `12 × M` |
| Đôi heo, heo cao nhất của đôi là Rô/Cơ | Bốn đôi thông | `15 × M` |
| Ba đôi thông | Tứ quý | `6 × M` |
| Ba đôi thông | Bốn đôi thông | `9 × M` |
| Tứ quý | Bốn đôi thông | `12 × M` |
| Ba đôi thông | Ba đôi thông mạnh hơn | `3 × M` |
| Tứ quý | Tứ quý hạng cao hơn | `6 × M` |
| Bốn đôi thông | Bốn đôi thông mạnh hơn | `9 × M` |

Chuỗi chồng: cộng từng lần chặt theo bảng, người đầu chuỗi trả tổng cho người chặt cuối.

Ví dụ: A đánh `2 Cơ`. B chặt bằng ba đôi thông. C chặt chồng bằng tứ quý. Vòng kết thúc. A trả C: `6 × M` (heo Cơ bị ba đôi thông) + `6 × M` (ba đôi thông bị tứ quý) = `12 × M`. B không nhận xu chặt.

## 6. Tính lá còn lại, cóng, thối

Khi một người hết bài, ván dừng. Những người khác xếp theo số lá còn lại, ít lá hơn xếp trên. Cùng số lá thì cùng mức phạt lá. Thối vẫn tính riêng cho từng người.

### 6.1 Phạt lá

Mỗi người thua trả người Nhất:

```text
phat_la = so_la_con × M
```

Nếu người thua **cóng**: `phat_la = 26 × M`. Cóng nghĩa là trong cả ván người đó **chưa đánh được nước nào**, chỉ bỏ lượt hoặc bị timeout bỏ lượt. Người cóng vẫn bị tính thối trên 13 lá.

Người đã đánh ít nhất một nước thì không cóng, dù sau đó chỉ bỏ lượt.

### 6.2 Thối heo

Mỗi heo còn trên tay khi thua, trả thêm cho người Nhất:

| Heo còn | Phạt thêm |
|---|---|
| `2 Bích` hoặc `2 Chuồn` | `3 × M` mỗi lá |
| `2 Rô` hoặc `2 Cơ` | `6 × M` mỗi lá |

Thối heo cộng dồn với phạt lá. Người cóng giữ 4 heo vẫn trả thối heo.

### 6.3 Thối hàng

Nếu trên tay còn **nguyên** một hàng chưa bị đánh, phạt thêm cho người Nhất. Nhận diện theo thứ tự từ hàng lớn xuống hàng nhỏ. Mỗi lá chỉ thuộc một hàng thối.

Thứ tự nhận diện:

1. Bốn đôi thông còn nguyên: `8 × M` mỗi hàng.
2. Ba đôi thông còn nguyên, chưa dùng lá ở bước 1: `6 × M`.
3. Tứ quý còn nguyên: `4 × M`.
4. Sám cô còn nguyên: `2 × M`.
5. Đôi còn nguyên: `1 × M`.

Sảnh còn trên tay **không** bị thối hàng. Rác không thối hàng.

Ví dụ: còn `7-7-7-7` và `8-8`. Thối tứ quý `4 × M` + đôi `1 × M`. Không tách tứ quý thành hai đôi.

### 6.4 Công thức một người thua

```text
tra_cho_nhat = phat_la + thoi_heo + thoi_hang
```

Người Nhất nhận tổng từ mọi người thua, cộng tiền chặt nếu người Nhất là người chặt cuối của các vòng trong ván. Tiền chặt của vòng đã kết thúc trước đó cộng vào người chặt cuối vòng đó, không đợi đến cuối ván mới đổi người nhận. Worker giữ sổ tạm trong ván, settlement một lần khi ván đóng.

## 7. Tới trắng

Kiểm tra ngay sau chia. Nếu nhiều người tới trắng, người có hạng tới trắng cao hơn thắng. Cùng hạng: so lá cao nhất trên tay, chất theo mục 3.

Hạng tới trắng từ cao xuống thấp:

| Hạng | Tên | Điều kiện |
|---:|---|---|
| 1 | Sảnh rồng đồng hoa | Có 12 lá `3` đến `A` cùng một chất |
| 2 | Sảnh rồng | Có đủ 12 lá `3,4,5,6,7,8,9,10,J,Q,K,A`, chất bất kỳ |
| 3 | Sáu đôi | Có 6 đôi bất kỳ trong 13 lá |
| 4 | Năm đôi thông | Có 5 đôi hạng liên tiếp, không chứa 2 |
| 5 | Tứ quý heo | Có cả 4 lá 2 |
| 6 | Đồng màu | 13 lá cùng màu: toàn đỏ `Cơ+Rô` hoặc toàn đen `Chuồn+Bích` |
| 7 | Bốn sám cô | Có 4 sám cô trong 13 lá |
| 8 | Tứ quý 3 | Có cả 4 lá 3 |

Tứ quý 3 được tính ở mọi ván, không chỉ ván đầu.

Khi có tới trắng:

- Người thắng nhận từ **mỗi** người khác `26 × M`.
- Mỗi người thua vẫn trả thêm thối heo và thối hàng theo mục 6, trên cả 13 lá.
- Không tính cóng riêng vì `26 × M` đã bằng mức cóng.
- Không có vòng chặt.

## 8. Thoát bàn giữa ván

Hai trường hợp khác nhau:

### 8.1 Mất kết nối

- Ghế giữ nguyên. Auto-play theo luật timeout mục 4.
- Reconnect trong 30 giây: trả quyền điều khiển, giữ bài.
- Quá 30 giây không reconnect: chuyển sang luật thoát bàn mục 8.2.

### 8.2 Thoát bàn hoặc bị xử thua bỏ ván

Luật đã chọn: **đền bài**. Không dùng bot đánh hết ván.

1. Người thoát bị loại khỏi vòng đánh. Lá còn lại của người đó úp, không đưa cho người khác.
2. Người thoát bị xử **cóng**, dù đã đánh vài nước: trả người Nhất `26 × M` cộng thối heo và thối hàng trên các lá còn lại lúc thoát.
3. Nếu người thoát đang giữ quyền ra bài, quyền chuyển cho người còn lại kế tiếp theo chiều kim đồng hồ.
4. Ván tiếp tục với những người còn lại. Người hết bài trước vẫn là Nhất.
5. Nếu sau khi loại chỉ còn một người: người đó thắng, ván dừng.
6. Người thoát không nhận tiền chặt của các vòng sau thời điểm thoát. Tiền chặt các vòng trước khi thoát vẫn giữ theo mục 5.3.
7. Đứng dậy hợp lệ chỉ giữa hai ván.

Rời bàn khi chưa chia bài của ván mới: hoàn phần Locked còn lại, không phạt.

## 9. Rake

Sau khi tính xong mọi khoản chuyển giữa người chơi:

```text
gross_nhat = tổng xu người Nhất nhận từ phạt lá, cóng, thối, tới trắng
rake = min(floor(gross_nhat × 5 / 100), 20 × M)
```

Rake trừ từ phần người Nhất nhận, ghi `FEE`. Tiền chặt **không** nằm trong `gross_nhat` để tính rake.

Ván tới trắng vẫn thu rake trên tổng `26 × M × số người thua`.

## 10. Hạch toán

1. Ngồi bàn: `LOCK` `80 × M`.
2. Trong ván không Lock thêm. Mọi khoản phạt phải nằm trong Locked đã giữ. Vì đã yêu cầu tối thiểu `80 × M`, một ván không làm Locked âm. Nếu một luật sau này tăng hệ số, phải tăng mức Lock tối thiểu cùng lúc.
3. Settlement: `PVP_TRANSFER` từ Locked người trả sang Available người nhận. Rake từ Locked người Nhất sang `FEE`.
4. Đứng dậy giữa hai ván: `REFUND` Locked còn lại.

Nếu một người không đủ Locked vì lỗi giữ chỗ, worker không được để số âm. Trường hợp đó là lỗi hệ thống: dừng settlement, giữ Locked, báo vận hành. Không tự giảm hệ số.

Idempotency:

- `tienlen:lock:{table_id}:{user_id}:{seq}`
- `tienlen:settle:{hand_id}:{user_id}`
- `tienlen:rake:{hand_id}`

## 11. Edge cases bắt buộc

| Tình huống | Xử lý |
|---|---|
| Ván đầu, nước đầu không chứa 3 Bích | Từ chối nước đi |
| 4 đôi thông chặt đôi heo khi chưa có vòng | Được. 4 đôi thông chặt đôi heo không cần có vòng bài trước |
| 3 đôi thông đánh lên đôi heo | Từ chối |
| Chặt chồng 3 lớp | Người đầu chuỗi trả tổng hệ số cho người chặt cuối |
| Tới trắng và người khác cũng tới trắng | So hạng mục 7 |
| Người chưa đánh nước nào, ván kết thúc | Cóng, `26 × M` + thối |
| Còn tứ quý trên tay | Thối tứ quý, không thối thành đôi |
| Thoát bàn giữa ván | Đền cóng, ván tiếp tục |
| Mất mạng 10 giây rồi vào lại | Auto-play trong lúc mất mạng, rồi trả quyền |
| Hai người cùng còn 5 lá | Cùng `5 × M`, thối tính riêng |
| Hết bài đồng thời | Không xảy ra: mỗi lượt chỉ một người đánh |
| 2 người, một người thoát | Người còn lại thắng ngay |

## 12. Việc tài liệu này không làm

- Combo validator: TL-T03.
- Tới trắng, chặt chồng, thối, cóng trên code: TL-T04.
- FSM 15 giây: TL-T05.
- Auto-play và settlement runtime: TL-T06.
