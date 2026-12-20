# PK-T02 — UI bàn Poker

Prototype: [`prototype/games/poker/`](../../prototype/games/poker/). Luật: [`docs/games/poker.md`](../games/poker.md).

## Bố cục

Bàn bầu dục, 6-max hoặc 9-max. Pot và bài chung nằm giữa. Mỗi ghế hiện tên, stack, cược vòng, bài úp hoặc bài mình, nút Dealer.

Góc nhìn: chọn ghế đang ngồi. Ghế đó luôn nằm đáy bàn; các ghế khác xoay theo chiều kim đồng hồ.

## Mức cược

Nút nhanh **1/2**, **2/3**, **Pot**, **All-in**. Thanh trượt Raise. Hành động Fold / Call / Raise. Prototype chỉ đổi số trên UI.

## Acceptance

| Tiêu chí | Chỗ đáp ứng |
|---|---|
| Bố cục bàn bầu dục | Mặt bàn oval, ghế quanh vành |
| Vị trí ghế xoay theo góc nhìn user | Select ghế, ghế mình ở đáy |
| Thanh chọn mức cược 1/2, 2/3, Pot, All-in | Hàng nút trên thanh cược |
| Desktop và mobile | Bàn thấp hơn trên khung 390 |
