# LD-T01 — Đặc tả nghiệp vụ Lô Đề giải trí

Kỳ quay xu ảo. Không có tiền thật. Không mua vé số thật. Kết quả 3 miền chỉ là dãy số để so vé giải trí trong hệ thống.

Tài liệu này chốt Bao lô 2/3 số, Đề đầu/đuôi, Xiên 2/3/4, 3 càng, Lô trượt, giờ cut-off, và cách tính nháy. Backend LD-T03 đến LD-T07 bám theo đây.

## 1. Phạm vi đã chốt

| Hạng mục | Luật đã chọn |
|---|---|
| Sản phẩm | Giải trí. 3 miền và quay nhanh |
| 1 điểm | **100 xu** |
| Nháy Bao lô | Mỗi lần số xuất hiện ở đúng vị trí giải thì cộng 1 nháy. Trả thưởng nhân số nháy |
| Xiên | Chỉ cần mỗi số về **ít nhất 1 nháy**. Không nhân nháy |
| Đề đầu / Đề đuôi / 3 càng | So đúng một vị trí trên giải Đặc biệt. Không có nháy |
| Lô trượt | Chọn đúng **4 số** khác nhau. Thắng khi cả 4 số đều **0 nháy** |
| Sau cut-off | Từ chối đặt vé. Từ chối hủy vé đã nhận |
| Múi giờ | `Asia/Ho_Chi_Minh` |

## 2. Cấu trúc giải

### 2.1 Miền Bắc — 27 giải

| Giải | Số chữ số mỗi giải | Số lượng giải | Lấy 2 số cuối | Lấy 3 số cuối |
|---|---:|---:|---|---|
| Đặc biệt | 5 | 1 | Có | Có |
| Nhất | 5 | 1 | Có | Có |
| Nhì | 5 | 2 | Có | Có |
| Ba | 5 | 6 | Có | Có |
| Tư | 4 | 4 | Có | Có |
| Năm | 4 | 6 | Có | Có |
| Sáu | 3 | 3 | Có | Có |
| Bảy | 2 | 4 | Có | Không |

Tổng giải = 27. Bao lô 2 số có **27** vị trí. Bao lô 3 số có **23** vị trí.

### 2.2 Miền Nam và Miền Trung — 18 giải

| Giải | Số chữ số mỗi giải | Số lượng giải | Lấy 2 số cuối | Lấy 3 số cuối |
|---|---:|---:|---|---|
| Tám | 2 | 1 | Có | Không |
| Bảy | 3 | 1 | Có | Có |
| Sáu | 4 | 3 | Có | Có |
| Năm | 4 | 1 | Có | Có |
| Tư | 5 | 7 | Có | Có |
| Ba | 5 | 2 | Có | Có |
| Nhì | 5 | 1 | Có | Có |
| Nhất | 5 | 1 | Có | Có |
| Đặc biệt | 6 | 1 | Có | Có |

Tổng giải = 18. Bao lô 2 số có **18** vị trí. Bao lô 3 số có **17** vị trí.

Mỗi đài một bảng kết quả riêng. User chọn một đài khi đặt. Không gộp nhiều đài vào một vé.

### 2.3 Quay nhanh

Hai loại kỳ ảo, luôn dùng cấu trúc **Miền Bắc 27 giải**:

| Mã | Chu kỳ | Cấu trúc |
|---|---|---|
| `FAST_1M` | 60 giây | 27 giải như Miền Bắc |
| `FAST_5M` | 300 giây | 27 giải như Miền Bắc |

Kết quả quay nhanh do server sinh bằng CSPRNG, mỗi giải đủ số chữ số ở mục 2.1. Không lấy kết quả 3 miền thật cho kỳ nhanh.

## 3. Lịch 3 miền và cut-off

Giờ theo `Asia/Ho_Chi_Minh`. Cut-off là thời điểm server ngừng nhận vé.

| Kỳ | Ngày | Giờ quay dự kiến | Cut-off |
|---|---|---|---|
| Miền Nam | Mỗi ngày | 16:15 | **16:05:00** cùng ngày |
| Miền Trung | Mỗi ngày | 17:15 | **17:05:00** cùng ngày |
| Miền Bắc | Mỗi ngày | 18:15 | **18:05:00** cùng ngày |
| `FAST_1M` | Liên tục | Mỗi phút, giây 00 | Giây **50** của phút đó |
| `FAST_5M` | Liên tục | Phút chia hết cho 5, giây 00 | **20 giây** trước giờ quay |

Luật đồng hồ:

- Vé nhận khi timestamp server **nhỏ hơn** cut-off.
- Đúng `16:05:00.000` của kỳ Miền Nam: từ chối.
- Sau cut-off: từ chối đặt vé mới và từ chối hủy vé đã nhận.
- Trước cut-off: user được hủy vé của chính mình, hoàn 100% xu đã Lock.
- Kỳ 3 miền bị hoãn: giữ vé, không settlement đến khi có kết quả đã duyệt. Admin hủy cả kỳ thì hoàn mọi vé của kỳ đó.
- Không có kết quả sau 2 giờ kể từ giờ quay dự kiến: tự hủy kỳ, hoàn vé.

Quay nhanh không phụ thuộc lịch 3 miền. Cut-off quay nhanh vẫn khóa hủy vé.

## 4. Cách lấy số và đếm nháy

Chuẩn hóa số đặt:

- Lô 2, Đề, Xiên, Lô trượt: đúng 2 chữ số, `00`–`99`. `7` phải gửi `07`.
- Lô 3 và 3 càng: đúng 3 chữ số, `000`–`999`.

### 4.1 Nháy Bao lô 2

Với mỗi giải trong bảng, lấy 2 chữ số cuối. Nếu bằng số đã đặt, nháy tăng 1.

```text
nhay_2(so) = số giải mà hai chữ số cuối = so
```

Một giải chỉ cộng tối đa 1 cho một số. Cùng một số về ở 3 giải khác nhau thì nháy = 3.

Ví dụ Miền Bắc: `45` xuất hiện ở Đặc biệt `xx45`, giải Tư `xx45`, giải Bảy `45` → nháy = 3.

### 4.2 Nháy Bao lô 3

Chỉ xét giải có từ 3 chữ số trở lên. Lấy 3 chữ số cuối.

```text
nhay_3(so) = số giải đủ 3 chữ số mà ba chữ số cuối = so
```

Giải 2 chữ số không tạo nháy lô 3.

### 4.3 Đề đuôi

2 chữ số cuối của giải Đặc biệt. Trúng khi bằng số đặt. Không đếm nháy.

### 4.4 Đề đầu

2 chữ số đầu của giải Đặc biệt. Trúng khi bằng số đặt. Không đếm nháy.

- Miền Bắc, Đặc biệt 5 chữ số `ABCDE`: đề đầu = `AB`, đề đuôi = `DE`.
- Miền Nam/Trung, Đặc biệt 6 chữ số `ABCDEF`: đề đầu = `AB`, đề đuôi = `EF`.
- Quay nhanh dùng Đặc biệt 5 chữ số như Miền Bắc.

### 4.5 Ba càng

3 chữ số cuối của giải Đặc biệt. Trúng khi bằng số đặt. Không đếm nháy.

### 4.6 Xiên 2 / Xiên 3 / Xiên 4

Vé gồm đúng 2, 3 hoặc 4 số lô 2 **khác nhau**. Thứ tự không quan trọng. Trùng số trên cùng vé bị từ chối.

Thắng khi **mọi** số trên vé có `nhay_2 >= 1`. Thiếu một số thì thua cả vé. Nháy lớn hơn 1 không tăng thưởng Xiên.

### 4.7 Lô trượt 4

Vé gồm đúng 4 số lô 2 khác nhau. Thắng khi cả 4 số đều có `nhay_2 = 0`. Một số về dù chỉ 1 nháy thì vé thua.

## 5. Giá điểm và trả thưởng

1 điểm = 100 xu. User đặt số nguyên điểm `D >= 1`.

Tiền Lock khi đặt = giá 1 điểm × `D`.
Tiền thắng về Available = đơn giá trả × `D` × hệ số. Hệ số là số nháy với Bao lô; là 1 với các loại còn lại khi trúng; là 0 khi trượt.

Cột trả trong bảng dưới là **tổng xu cộng vào Available khi thắng**, đã gồm hoàn gốc. Lãi bằng tổng nhận trừ tiền đã Lock.

### 5.1 Bảng giá

| Loại cược | Miền áp dụng | Giá 1 điểm | Trả khi trúng, mỗi điểm |
|---|---|---:|---|
| Bao lô 2 | Bắc, `FAST_1M`, `FAST_5M` | 2.300 | 8.000 × nháy |
| Bao lô 2 | Nam, Trung | 1.800 | 8.000 × nháy |
| Bao lô 3 | Bắc, `FAST_1M`, `FAST_5M` | 2.300 | 70.000 × nháy |
| Bao lô 3 | Nam, Trung | 1.800 | 70.000 × nháy |
| Đề đuôi | Mọi kỳ | 100 | 7.000 |
| Đề đầu | Mọi kỳ | 100 | 7.000 |
| 3 càng | Mọi kỳ | 100 | 70.000 |
| Xiên 2 | Mọi kỳ | 100 | 1.000 |
| Xiên 3 | Mọi kỳ | 100 | 4.000 |
| Xiên 4 | Mọi kỳ | 100 | 10.000 |
| Lô trượt 4 | Mọi kỳ | 100 | 250 |

Giá theo miền đã chốt: Bao lô Bắc thu 23 lần đơn vị 100 xu; Bao lô Nam/Trung thu 18 lần. Các loại còn lại cùng giá mọi miền.

Ví dụ:

- Bắc, Bao lô 2, số `45`, 2 điểm, nháy 3: Lock `2.300 × 2 = 4.600`. Trúng nhận `8.000 × 2 × 3 = 48.000`.
- Nam, Bao lô 2, 1 điểm, nháy 1: Lock 1.800. Nhận 8.000.
- Đề đuôi 5 điểm, trúng: Lock 500. Nhận 35.000.
- Xiên 3, 2 điểm, đủ 3 số: Lock 200. Nhận 8.000. Một số về 2 nháy vẫn chỉ nhận 8.000.
- Lô trượt 4, 1 điểm, cả 4 số không về: Lock 100. Nhận 250.

Vé thua: Locked chuyển `HOUSE`. Vé thắng: gốc từ Locked và lãi từ `HOUSE` về Available theo ledger spec. Không thu phí sàn thêm trên Lô Đề P0.

## 6. Trần điểm

| Loại | Max điểm / user / số / kỳ | Max điểm / user / kỳ |
|---|---:|---:|
| Bao lô 2 | 100 | 500 |
| Bao lô 3 | 50 | 200 |
| Đề đầu, Đề đuôi | 200 | 400 |
| 3 càng | 50 | 100 |
| Xiên 2/3/4 | 100 | 200 |
| Lô trượt 4 | 100 | 200 |

Một vé được gồm nhiều dòng cược. Mỗi dòng một loại và một bộ số. Tổng điểm trên vé vẫn phải nằm trong trần user/kỳ của từng loại.

Trần số toàn hệ thống theo kỳ, mặc định:

| Loại | Max điểm toàn bộ user trên cùng một bộ số |
|---|---:|
| Bao lô 2 | 5.000 |
| Bao lô 3 | 1.000 |
| Đề đầu hoặc Đề đuôi | 10.000 |
| 3 càng | 1.000 |
| Xiên | 2.000 trên cùng một tổ hợp đã sắp xếp |
| Lô trượt 4 | 2.000 trên cùng một tổ hợp đã sắp xếp |

Chạm trần thì từ chối điểm vượt. Không nhận một phần.

## 7. Vòng đời kỳ

| Pha | Việc |
|---|---|
| `OPEN` | Nhận vé, Lock xu |
| `CUTOFF` | Khóa nhận vé và khóa hủy |
| `RESULTED` | Có đủ bảng giải. 3 miền cần admin duyệt nếu nhập tay |
| `SETTLING` | So vé, trả thưởng theo lô |
| `SETTLED` | Đóng kỳ, phát sự kiện kết thúc |
| `VOID` | Hủy kỳ, hoàn mọi vé chưa settlement xong. Vé đã settlement không hoàn ngược, trừ khi cả kỳ bị void trước khi đóng |

Kết quả thiếu giải: không settlement. Chờ đủ hoặc void.

## 8. Hạch toán

1. Đặt vé: `LOCK` đúng tiền mục 5. Idempotency `lotto:lock:{ky_id}:{user_id}:{ticket_seq}`.
2. Hủy trước cut-off: `REFUND`.
3. Thua: `SETTLE_LOSS`.
4. Thắng: `SETTLE_WIN` với tổng nhận = đơn giá trả × điểm × hệ số.
5. Void kỳ: `REFUND` vé còn Locked.

Không có Jackpot Lô Đề ở P0.

## 9. Edge cases bắt buộc

| Tình huống | Xử lý |
|---|---|
| Bao lô 2, số về 3 giải | Nháy = 3, thưởng × 3 |
| Bao lô 3, số chỉ về ở giải 2 chữ số | Không tính nháy lô 3 |
| Đề đầu trúng, đề đuôi trượt | Hai cửa độc lập |
| Đặc biệt `12345`, đặt đề đầu `12` | Trúng đề đầu |
| Đặc biệt `12345`, đặt đề đuôi `45` | Trúng đề đuôi |
| Xiên 2, một số về 2 nháy, số kia 0 nháy | Thua |
| Xiên 2, cả hai về | Thắng, không nhân nháy |
| Lô trượt, 1 trong 4 số về | Thua |
| Đặt lúc cut-off | Từ chối |
| Hủy sau cut-off | Từ chối |
| Hủy trước cut-off | Hoàn đủ |
| Vé `7` không có số 0 đứng trước | Từ chối. Phải là `07` |
| Kỳ 3 miền chưa duyệt kết quả | Không trả thưởng |
| Đúng `12:00:50` của `FAST_1M` | Cut-off kỳ quay lúc `12:01:00`. Từ chối vé của kỳ đó. Vé mới chỉ nhận cho kỳ sau nếu kỳ sau đã `OPEN` |

Kỳ quay nhanh kế tiếp mở ngay sau cut-off kỳ trước, để user đặt cho kỳ sắp quay. Worker không nhận vé cho kỳ đã cut-off.

## 10. Việc tài liệu này không làm

- Cron mở kỳ và cut-off runtime: LD-T03.
- Sinh kết quả và nhập KQXS: LD-T04, xem [`docs/lotto-draw.md`](../lotto-draw.md).
- API đặt vé: LD-T05.
- Engine so khớp: LD-T06.
- Batch settlement: LD-T07.
