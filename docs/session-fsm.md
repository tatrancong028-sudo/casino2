# CORE-T27 — Abstract FSM cho game phiên

Khung vòng đời dùng chung cho game phiên nhà cái. Xu ảo. Không phải game đầy đủ: không sinh kết quả, không lock xu, không settlement.

## 1. Vòng đời chuẩn

```text
BETTING -> LOCKING -> REVEALING -> PAYOUT -> BETTING
```

| Pha | Ý nghĩa |
|---|---|
| `BETTING` | Nhận cược. Chỉ pha này `acceptsBets = true`. |
| `LOCKING` | Khóa bàn. Cược mới bị từ chối. |
| `REVEALING` | Công bố kết quả. RNG từng game thuộc task sau. |
| `PAYOUT` | Trả xu phiên. Ledger thuộc task sau. |

Sau `PAYOUT`, máy quay lại `BETTING` cho vòng kế tiếp và tăng `round`.

Mọi chuyển pha khác bị từ chối: nhảy cóc, đi lùi, hoặc ở lại cùng pha. Pha không đổi khi chuyển bị từ chối.

## 2. Dùng chung

Một lớp `AbstractSessionFsm` trong [`apps/game-workers`](../apps/game-workers). Các game phiên nhà cái tạo cùng máy đó:

- Tài Xỉu (`tai-xiu`)
- Baccarat (`baccarat`)
- Xóc Đĩa (`xoc-dia`)
- Bầu Cua (`bau-cua`)

Thời lượng từng pha và FSM riêng Baccarat thuộc BC-T05. Tài Xỉu map Betting 45s / Balance 5s / Reveal 10s lên máy này: [`docs/tai-xiu-fsm.md`](tai-xiu-fsm.md). Xóc Đĩa kế thừa máy này và thêm `SHAKING`: [`docs/xoc-dia-fsm.md`](xoc-dia-fsm.md). Bầu Cua kế thừa máy này ở [`docs/bau-cua-fsm.md`](bau-cua-fsm.md) (BCU-T03). Đặt cược Bầu Cua: [`docs/bau-cua-bets.md`](bau-cua-bets.md) (BCU-T04). Lô Đề dùng lịch kỳ quay, không dùng FSM này.

Slot và game đối kháng không mở máy này.

## 3. Fan-out bàn (CORE-T21)

Khi worker chuyển pha, nó publish Redis kênh `ws:table:{table_id}` với envelope CORE-T21:

```json
{
  "target": "room",
  "roomId": "<tableId>",
  "payload": {
    "type": "session.phase",
    "game": "tai-xiu",
    "sessionId": "...",
    "tableId": "...",
    "previousPhase": "BETTING",
    "phase": "LOCKING",
    "round": 1,
    "acceptsBets": false
  }
}
```

WS Gateway đã subscribe kênh bàn và gửi tin tới thành viên bàn trên mọi instance.

## 4. Việc task này chưa làm

- FSM và luật từng game còn lại: BC-T05
- Đặt cược, cân cửa, trần cược cho game còn lại. Tài Xỉu: [`docs/tai-xiu-bets.md`](tai-xiu-bets.md)
- CSPRNG / Provably Fair lúc REVEALING cho Baccarat
- Payout trên Ledger
- Envelope JSON chuẩn CORE-T22
