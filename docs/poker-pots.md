# PK-T04 — Main pot, side pot và split pot

Module: [`packages/shared/src/poker-pots.ts`](../packages/shared/src/poker-pots.ts). Tái sử dụng evaluator 7 lá PK-T03. Xu ảo, số nguyên.

Luật lấy từ [`docs/games/poker.md`](games/poker.md) mục 1, 7 và 13. Bàn 2 đến 9 người.

## 1. Hoàn cược không ai theo

Trước khi chia pot, phần bỏ vượt mức cao thứ hai được hoàn cho người bỏ nhiều nhất.

Ví dụ all-in 100 / 250 / 400: hoàn 150 cho người 400. Còn 100 / 250 / 250.

## 2. Main pot và side pot

Sắp các mức đóng góp còn lại tăng dần.

1. Main pot = tổng phần mỗi người đóng tới mức thấp nhất. Người đã fold vẫn để xu trong pot, không được nhận.
2. Mỗi mức cao hơn tạo một side pot từ phần vượt mức trước. Chỉ người đã bỏ tới mức đó và chưa fold mới được tranh.

Người thắng từng pot là tay 7 lá mạnh nhất trong những người được tranh pot đó, so bằng `evaluateSevenCardHand`.

## 3. Split pot và chip lẻ

Cùng hạng và cùng kicker thì hòa. Chia đều số xu của pot đó.

Xu dư không chia hết: phát từng 1 xu cho người thắng, bắt đầu từ người thắng đầu tiên bên trái nút Dealer, đi theo chiều kim đồng hồ.

## 4. Một người còn lại

Nếu mọi người khác fold, người còn lại thắng mọi pot sau khi đã hoàn phần không ai theo. Không cần mở bài.

## 5. Test

`packages/shared/test/poker-pots.test.ts`: all-in stack khác nhau, 9 người, hoàn cược heads-up, split pot, chip lẻ gần Dealer, fold, hòa main pot kèm người thắng side pot.
