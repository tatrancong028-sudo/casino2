# TX-T03 — Session FSM Tài Xỉu

Kế thừa [`AbstractSessionFsm`](session-fsm.md). Xu ảo. Task này chưa đặt cược, chưa cân cửa FIFO, chưa settlement Ledger.

Luật: [`docs/games/tai-xiu.md`](games/tai-xiu.md). CSPRNG và hash: [`docs/provably-fair.md`](provably-fair.md).

## 1. Thời lượng map lên vòng đời chung

Một phiên dài đúng 60.000 ms.

| Cửa sổ Tài Xỉu | Pha CORE-T27 | Thời lượng | Việc |
|---|---|---|---|
| Betting 45s | `BETTING` | 45.000 ms | Nhận cược (`acceptsBets = true`) |
| Balance 5s | `LOCKING` | 5.000 ms | Khóa bàn. Cân cửa thuộc TX-T04 |
| Reveal 10s | `REVEALING` | 10.000 ms | Công bố 3 xúc xắc |
| Hết phiên | `PAYOUT` | 0 ms | Tick settlement. Trả xu thuộc TX-T05 |

Sau `PAYOUT`, máy quay lại `BETTING` cho phiên kế tiếp.

`tick()` bắt kịp mọi cửa sổ đã hết hạn. Mốc pha giữ đúng lịch 45s / 5s / 10s, kể cả khi đồng hồ đến muộn. Tick muộn không khởi động lại cửa sổ kế tiếp từ thời điểm đến muộn.

## 2. Xúc xắc và Provably Fair

Lúc mở phiên, trước khi nhận cược:

1. Sinh `serverSeed` bằng `csprngHex`.
2. Sinh 3 mặt `1..6` bằng `csprngIntInclusive`. Không dùng `Math.random`.
3. Công khai `serverSeedHash = SHA-256(serverSeed)` và `outcomeHash = SHA-256(serverSeed:d1:d2:d3)`.
4. Giấu mặt xúc xắc và `serverSeed` đến `REVEALING`.

User kiểm chứng bằng `verifyTaiXiuFair` sau khi reveal.

Phân loại kết quả theo TX-T01: Bão khi 3 mặt giống nhau; không Bão thì Xỉu `4..10`, Tài `11..17`.

## 3. Chỗ xem code

- [`apps/game-workers/src/tai-xiu-fsm.ts`](../apps/game-workers/src/tai-xiu-fsm.ts)
- [`apps/game-workers/src/tai-xiu-dice.ts`](../apps/game-workers/src/tai-xiu-dice.ts)
- Test: [`apps/game-workers/test/tai-xiu-fsm.test.ts`](../apps/game-workers/test/tai-xiu-fsm.test.ts)

## 4. Việc task này chưa làm

- API/WS đặt cược và cân cửa FIFO: TX-T04
- Batch settlement và nổ hũ: TX-T05
- Bảng cầu: TX-T06
