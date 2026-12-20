# BCU-T03 — Session FSM Bầu Cua & CSPRNG

Kế thừa FSM phiên nhà cái CORE-T27. Xu ảo. Không đặt cược, không trả thưởng ledger.

Luật: [`docs/games/bau-cua.md`](games/bau-cua.md). Vòng đời dùng chung: [`docs/session-fsm.md`](session-fsm.md).

## 1. Kế thừa Abstract FSM

`BauCuaSessionFsm` kế thừa `AbstractSessionFsm`. Pha vẫn là:

```text
BETTING -> LOCKING -> REVEALING -> PAYOUT -> BETTING
```

Chuyển pha sai vẫn bị từ chối, pha không đổi. Cược chỉ nhận trong `BETTING`.

Đặc tả BCU-T01 có thêm `SHAKING` trước khi mở cược. Task này không thêm pha vào máy dùng chung. Việc `SHAKING` là bước cam kết kết quả lúc mở vòng: máy sinh 3 mặt và hệ số `M` trước khi `BETTING` nhận cược. Kết quả ẩn đến `REVEALING`.

## 2. Ba xúc xắc CSPRNG

Mỗi vòng sinh đúng 3 giá trị nguyên trong `[0..5]` bằng `crypto.randomInt` (CSPRNG của Node). Không dùng `Math.random`.

| Mã | Mặt |
|---:|---|
| 0 | `BAU` |
| 1 | `CUA` |
| 2 | `TOM` |
| 3 | `CA` |
| 4 | `GA` |
| 5 | `NAI` |

Thứ tự 3 xúc xắc được giữ. `count(F)` đếm số lần mặt `F` xuất hiện.

## 3. Multiplier bonus

Cấu hình `multiplierEnabled` (mặc định `true`, khớp `bau_cua.multiplier_enabled`).

- Tắt: `M = 1`, không quay hệ số.
- Bật: sau 3 mặt, quay một số nguyên đều `roll` trong `0..999` bằng CSPRNG.

| `roll` | `M` |
|---|---:|
| `0 .. 939` | 1 |
| `940 .. 984` | 2 |
| `985 .. 996` | 3 |
| `997 .. 999` | 5 |

`M` dùng chung cả phiên. Áp hệ số vào lãi thuộc BCU-T05. Task này chỉ sinh và công bố `M`.

## 4. Ẩn kết quả

Trong `BETTING` và `LOCKING`, `getRevealedOutcome()` ném `OUTCOME_HIDDEN`. Từ `REVEALING` đến hết `PAYOUT`, kết quả vòng hiện tại được đọc. Vòng sau cam kết bộ mặt và `M` mới khi quay lại `BETTING`.

Client chỉ nhận `publicSnapshot()`. Không gửi instance FSM. 3 xúc xắc và `M` nằm trong field `#outcome` đến lúc reveal.

## 5. Việc task này chưa làm

- Đặt cược nhiều cửa: [`docs/bau-cua-bets.md`](bau-cua-bets.md) (BCU-T04)
- Trả thưởng x1/x2/x3, áp `M`, phí sàn: BCU-T05
- Đồng hồ 45s từng pha
