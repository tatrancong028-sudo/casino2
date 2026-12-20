# 3C-T04 — Quản lý Chương Ba Cây

Worker: [`apps/game-workers/src/ba-cay-banker.ts`](../apps/game-workers/src/ba-cay-banker.ts). Bàn lấy từ Room Manager CORE-T28. Điểm và so bài dùng bộ máy 3C-T03. Luật bám [`docs/games/ba-cay.md`](games/ba-cay.md).

Xu ảo. Không khóa cược, không settlement. Việc đó thuộc 3C-T05 và 3C-T06.

## 1. Số dư tối thiểu

Min để làm Chương: `40 × mức cược bàn`.

Số dư = `available + locked` trên ví Ledger hiện có. Người dưới min không cầm chương và không mua chương.

Ván đầu, nếu chưa có Chương: ghế đủ min có chỉ số nhỏ nhất.

## 2. Cầm chương và bán chương

- `takeBanker`: người ngồi bàn, đủ min, nhận Chương khi ghế Chương đang trống.
- `sellBanker`: Chương hiện tại bán cho người khác đang ngồi và đủ min. Người mua làm Chương ngay.

## 3. Luân chuyển khi 10 điểm

Luật `rotateOnTen` bật hoặc tắt theo bàn.

Khi bật, sau ván: người cửa thắng Chương với 10 điểm hoặc Sáp, và vẫn đủ min, nhận Chương. Nhiều người đủ điều kiện: hệ số cao hơn trước, cùng hệ số thì ghế gần Chương hơn theo chiều kim đồng hồ.

Khi tắt, thắng 10 điểm không đổi Chương.

Bộ máy điểm 3C-T03 tính 10 điểm và so bài. Sáp đi cùng luật xin Chương trong đặc tả 3C-T01.

## 4. Chuyển quyền khi hết xu hoặc thoát bàn

- Chương còn ngồi nhưng số dư `< min`: chuyển cho ghế đủ min tiếp theo theo chiều kim đồng hồ.
- Chương rời bàn qua Room Manager: chuyển tương tự.
- Không còn ai đủ min: bàn không có Chương.

`refresh` đọc lại ghế Room Manager và số dư ví, rồi chuyển quyền nếu cần.

## 5. Test

`apps/game-workers/test/ba-cay-banker.test.ts`: từ chối dưới min, bán chương, xoay khi 10 điểm bật/tắt, chuyển khi dưới min, chuyển khi thoát bàn.
