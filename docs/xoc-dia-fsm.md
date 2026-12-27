# XD-T03 — Session FSM Xóc Đĩa & 4 đồng xu CSPRNG

`game_code`: `xoc-dia`. Xu ảo. Kế thừa [`AbstractSessionFsm`](session-fsm.md). Luật bàn: [`docs/games/xoc-dia.md`](games/xoc-dia.md).

Task này làm FSM phiên và bộ sinh 4 quân. Đặt cược thuộc XD-T04. Settlement thuộc XD-T05.

## 1. Pha Xóc Đĩa

```text
SHAKING -> BETTING -> LOCKING -> OPENING -> SHAKING
```

| Pha | Thời lượng P0 | Việc |
|---|---|---|
| `SHAKING` | 2s | Sinh 4 quân, công khai SHA-256 server seed. Chưa nhận cược. |
| `BETTING` | 30s | Nhận cược. |
| `LOCKING` | 3s | Khóa bàn. |
| `OPENING` | 10s | Mở bát, công bố 4 quân và server seed. |

Tổng 45.000 ms. `xocDiaPhaseAtElapsed` chia mốc đó. Worker không chạy đồng hồ nền trong task này; caller gọi chuyển pha.

Chỉ `BETTING` có `acceptsBets = true`.

## 2. Ánh xạ lên FSM nhà cái dùng chung

`XocDiaSessionFsm` kế thừa `AbstractSessionFsm`.

| Pha Xóc Đĩa | Pha nhà cái CORE-T27 |
|---|---|
| `SHAKING` | `BETTING`, nhưng `acceptsBets = false` |
| `BETTING` | `BETTING` |
| `LOCKING` | `LOCKING` |
| `OPENING` | `REVEALING` rồi `PAYOUT` |

`SHAKING` nằm trên `BETTING` của máy dùng chung vì CORE-T27 không có pha xóc. Cược vẫn bị từ chối cho đến khi Xóc Đĩa vào `BETTING`.

## 3. CSPRNG và Provably Fair

1. `SHAKING` sinh `serverSeed` bằng `crypto.randomBytes` (32 byte).
2. Công khai `serverSeedHash = SHA-256(serverSeed)` trước khi nhận cược.
3. Kết hợp `clientSeed` và `nonce` (`nonce` = `round`).
4. Mỗi quân lấy một bit từ HMAC-SHA256, rejection sampling, không dùng `Math.random`.
5. Mặt quân ẩn đến `OPENING`. Sau đó user kiểm `verifyXocDiaRound`.

`generateFourCoinsCsprng` rút 4 quân độc lập bằng `crypto.randomInt`. Phiên bàn dùng seed đã cam kết để kết quả không đổi sau khi thấy tiền cược.

## 4. Việc task này chưa làm

- Batch settlement: XD-T05

Đặt cược: [`docs/xoc-dia-betting.md`](xoc-dia-betting.md).
