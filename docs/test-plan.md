# CORE-T51 — Test Plan hệ thống lõi

Kịch bản E2E cho **Auth**, **Wallet**, **WS Reconnect**, **Backoffice** và **Event**. Phạm vi: website game giải trí dùng xu ảo. Xu không đổi thành tiền thật. Không có case nạp, rút, hay cổng thanh toán.

Phụ thuộc tài liệu: CORE-T01 [`docs/hld.md`](hld.md). Schema và sổ cái trên nhánh này: [`docs/erd.md`](erd.md), [`docs/ledger-spec.md`](ledger-spec.md).

Tài liệu này là bộ case. **Chưa chạy E2E.** Không case nào trong file này được ghi là đã pass.

## 1. Cách đọc

| Cột | Ý nghĩa |
|---|---|
| ID | Mã case |
| Ưu tiên | P0 bắt buộc khi đủ điều kiện chạy |
| Điều kiện chạy | Task phải xong trước khi case được phép chạy |
| Trạng thái | `blocked` = chưa chạy được vì task sau chưa sẵn trên môi trường kiểm thử. `ready` chỉ dùng khi đủ điều kiện; hiện không có case `ready` |

Khi một case `blocked`, kết quả để trống. Không suy ra pass từ prototype, schema, hay spec.

Môi trường dự kiến khi chạy: staging có API Gateway, WS Gateway, Ledger, PostgreSQL, Redis, Message Queue, và Backoffice nội bộ.

Dữ liệu xu dùng số nguyên. Mọi cộng trừ đi qua Ledger, có Idempotency Key.

## 2. Auth

Luồng HLD: đăng nhập username, email hoặc SĐT; OAuth; OTP khi 2FA bật; một phiên; rate limit theo IP, user và device fingerprint.

Các case siết trên sheet: đăng nhập SĐT, OAuth, 2FA OTP, giới hạn device fingerprint.

| ID | Case | Các bước chính | Kỳ vọng | Điều kiện chạy | Trạng thái |
|---|---|---|---|---|---|
| AUTH-01 | Đăng ký username/email | Gửi form hợp lệ, xác thực OTP nếu luồng yêu cầu | Tạo user, cấp token, cộng xu tân thủ đúng một lần qua sổ cái | CORE-T06, CORE-T10, CORE-T14 | blocked |
| AUTH-02 | Đăng nhập username | Đăng nhập đúng mật khẩu, 2FA tắt | Access token + refresh token, vào được API riêng tư | CORE-T06, CORE-T10 | blocked |
| AUTH-03 | Đăng nhập email | Đăng nhập bằng email đã xác thực | Giống AUTH-02 | CORE-T06, CORE-T10 | blocked |
| AUTH-04 | Đăng nhập SĐT | Đăng nhập bằng số điện thoại đã đăng ký | Thành công như username; SĐT sai định dạng bị từ chối | CORE-T06, CORE-T10 | blocked |
| AUTH-05 | Sai mật khẩu | Gửi mật khẩu sai | Không cấp phiên; thông báo lỗi chung, không lộ user tồn tại hay không | CORE-T06, CORE-T10 | blocked |
| AUTH-06 | Refresh token | Access hết hạn, gửi refresh còn hạn | Cấp access mới; refresh cũ bị thu hồi nếu xoay token | CORE-T06, CORE-T10 | blocked |
| AUTH-07 | Logout thu hồi token | Logout rồi gọi API bằng token cũ | 401; refresh không dùng lại được | CORE-T06, CORE-T10 | blocked |
| AUTH-08 | OAuth lần đầu | Hoàn tất OAuth với nhà cung cấp đã chốt | Tạo hoặc liên kết user, cấp JWT như đăng nhập thường | CORE-T53, CORE-T10 | blocked |
| AUTH-09 | OAuth token không hợp lệ | Gửi token OAuth giả hoặc hết hạn | Từ chối; không tạo user; không cấp JWT | CORE-T53 | blocked |
| AUTH-10 | OAuth liên kết tài khoản sẵn | User đã có email trùng identity OAuth | Liên kết vào user hiện có, không tạo bản sao | CORE-T53, CORE-T10 | blocked |
| AUTH-11 | 2FA OTP đúng | User bật 2FA, đăng nhập, gửi OTP đúng | Chỉ cấp phiên sau OTP đúng | CORE-T54, CORE-T10 | blocked |
| AUTH-12 | 2FA OTP sai | Gửi OTP sai | Không cấp phiên; còn lần thử | CORE-T54, CORE-T10 | blocked |
| AUTH-13 | 2FA OTP quá số lần | Sai OTP quá ngưỡng | Khóa bước xác thực; không cấp phiên | CORE-T54 | blocked |
| AUTH-14 | 2FA tắt | User không bật 2FA | Đăng nhập không hỏi OTP | CORE-T54, CORE-T10 | blocked |
| AUTH-15 | Quên mật khẩu OTP | Gửi mã, nhập đúng, đặt mật khẩu mới | Mật khẩu cũ hết hiệu lực | CORE-T06, CORE-T10, CORE-T54 | blocked |
| AUTH-16 | Single session | Đăng nhập thiết bị B khi thiết bị A đang mở | Phiên A bị đá; WS A mất quyền | CORE-T07, CORE-T20 | blocked |
| AUTH-17 | Device fingerprint tin cậy | Đăng nhập lại trên thiết bị đã lưu | Thiết bị nằm trong danh sách tin cậy | CORE-T07 | blocked |
| AUTH-18 | Thiết bị lạ | Đăng nhập fingerprint chưa từng thấy | Không đánh dấu tin cậy; có thể yêu cầu xác thực thêm theo cấu hình | CORE-T07 | blocked |
| AUTH-19 | Rate limit theo fingerprint | Gửi login dày từ cùng fingerprint | Gateway trả 429 theo cửa sổ Redis; fingerprint khác chưa bị khóa oan | CORE-T08 | blocked |
| AUTH-20 | Rate limit theo IP và user | Brute-force theo IP rồi theo user | 429; hết cửa sổ thì thử lại được | CORE-T08 | blocked |
| AUTH-21 | Token replay | Dùng lại access token đã logout hoặc refresh đã xoay | Bị từ chối | CORE-T06, CORE-T12 | blocked |
| AUTH-22 | Tài khoản bị khóa | Admin khóa user rồi user đăng nhập | Từ chối đăng nhập và từ chối WS | CORE-T44, CORE-T06 | blocked |

Prototype UI CORE-T09 không thay cho các case trên. Màn hình tĩnh chưa gọi API.

## 3. Wallet

Nguồn sự thật: Ledger. Available + Locked = tổng xu người chơi. Available và Locked không âm.

| ID | Case | Các bước chính | Kỳ vọng | Điều kiện chạy | Trạng thái |
|---|---|---|---|---|---|
| WAL-01 | Số dư sau đăng ký | Đăng ký mới, đọc ví | Available tăng đúng mức tân thủ; Locked = 0; có journal GRANT | CORE-T06, CORE-T14, CORE-T18 | blocked |
| WAL-02 | Lock khi đặt cược | Đặt cược hợp lệ | Available giảm, Locked tăng cùng số; tổng không đổi | CORE-T14 | blocked |
| WAL-03 | Lock thiếu xu | Đặt lớn hơn Available | Từ chối cả journal; số dư không đổi | CORE-T14 | blocked |
| WAL-04 | Unlock / refund | Hủy cược hoặc hoàn khi phiên hủy | Locked trả về Available; không tạo xu mới | CORE-T14 | blocked |
| WAL-05 | Thua | Settle loss | Locked giảm; xu vào HOUSE hoặc FEE theo spec; Available không tăng | CORE-T14 | blocked |
| WAL-06 | Thắng | Settle win | Locked về 0 phần cược; Available nhận payout | CORE-T14 | blocked |
| WAL-07 | Idempotency cùng key cùng payload | Gọi lại lock/payout cùng key | Không ghi journal lần hai; số dư không đổi thêm | CORE-T14 | blocked |
| WAL-08 | Idempotency cùng key khác payload | Đổi amount, giữ key | Conflict; không áp dụng lần hai | CORE-T14 | blocked |
| WAL-09 | Double spend hai tab | 100 request đặt cược đồng thời trên một user | Tổng lock không vượt Available ban đầu; số dư không âm | CORE-T14, CORE-T19 | blocked |
| WAL-10 | Lịch sử số dư | Sau vài journal, đọc lịch sử | Thứ tự thời gian, lọc game/thời gian, phân trang cursor | CORE-T17, CORE-T18 | blocked |
| WAL-11 | UI số dư realtime | Payout xong | Client thấy Available/Locked mới, không cần tải lại trang | CORE-T18, CORE-T23 | blocked |
| WAL-12 | Đối soát | Chạy job reconciliation | Tổng Nợ = Tổng Có; cache khớp ledger; lệch thì cảnh báo | CORE-T16 | blocked |
| WAL-13 | Batch settlement | Kết thúc phiên đông người | Mọi user được settle; không sót lock | CORE-T15 | blocked |
| WAL-14 | Không có luồng tiền thật | Rà API ví và UI | Không có endpoint nạp/rút/đổi xu thành tiền | CORE-T14, CORE-T18 | blocked |
| WAL-15 | Điều chỉnh admin | CSKH/SuperAdmin cộng hoặc trừ xu | Đi qua Ledger, có audit; user thường không gọi được | CORE-T44, CORE-T14 | blocked |

## 4. WS Reconnect

HLD: client realtime đi WS Gateway, JWT lúc mở kết nối, heartbeat, Redis Pub/Sub. CORE-T20 phát hiện rớt sau 10s. CORE-T23 hydrate state và đồng bộ đồng hồ.

| ID | Case | Các bước chính | Kỳ vọng | Điều kiện chạy | Trạng thái |
|---|---|---|---|---|---|
| WS-01 | Kết nối có JWT | Mở WS với access token hợp lệ | Vào sảnh; nhận presence | CORE-T20, CORE-T10 | blocked |
| WS-02 | Kết nối không JWT hoặc JWT sai | Mở WS thiếu/sai token | Đóng kết nối; không vào sảnh | CORE-T20 | blocked |
| WS-03 | Heartbeat | Giữ kết nối, trả pong | Không bị cắt khi pong đúng hạn | CORE-T20 | blocked |
| WS-04 | Mất heartbeat 10s | Ngừng pong | Server coi là rớt; giải phóng kết nối | CORE-T20 | blocked |
| WS-05 | Rớt mạng giữa sảnh | Tắt mạng rồi bật lại | Client tự reconnect, vào lại sảnh, số dư và danh sách game khớp server | CORE-T23, CORE-T24, CORE-T35 | blocked |
| WS-06 | Rớt mạng giữa ván phiên | Đang Tài Xỉu / Xóc Đĩa / Bầu Cua / Baccarat, mất WS | Sau reconnect, hydrate đúng phase, đồng hồ, cược đã lock | CORE-T23, CORE-T27 | blocked |
| WS-07 | Rớt mạng giữa ván PvP | Đang Poker / Tiến Lên / Ba Cây | Về đúng bàn, ghế, lượt; không tạo bàn mới | CORE-T23, CORE-T28 | blocked |
| WS-08 | Đồng bộ đồng hồ | Client lệch giờ | Áp time-offset; countdown khớp server | CORE-T23 | blocked |
| WS-09 | Seq và envelope | Nhận bản tin thiếu seq hoặc sai schema | Client bỏ hoặc yêu cầu hydrate; không áp state lệch | CORE-T22, CORE-T24 | blocked |
| WS-10 | Reconnect khi token hết hạn | Access hết hạn lúc rớt mạng | Refresh rồi mở WS lại; nếu refresh chết thì về đăng nhập | CORE-T10, CORE-T20, CORE-T23 | blocked |
| WS-11 | Hai node WS | User reconnect sang instance khác | Vẫn nhận tin bàn/sảnh nhờ Pub/Sub | CORE-T21 | blocked |
| WS-12 | Graceful shutdown | Tắt một WS Gateway | Client reconnect sang node còn lại; không mất lock xu | CORE-T20, CORE-T21 | blocked |
| WS-13 | Jackpot / số dư trên sảnh sau reconnect | Đang xem sảnh, rớt WS | Sau khi nối lại, jackpot và số dư không đứng ở giá trị cũ quá một nhịp hydrate | CORE-T23, CORE-T35, CORE-T30 | blocked |

## 5. Backoffice

API quản trị tách khỏi mặt người chơi, chỉ dùng trên mạng nội bộ. Mọi thay đổi ghi audit trước/sau.

| ID | Case | Các bước chính | Kỳ vọng | Điều kiện chạy | Trạng thái |
|---|---|---|---|---|---|
| BO-01 | RBAC SuperAdmin | SuperAdmin gọi API quản trị | Được cấu hình, khóa user, xem audit | CORE-T43 | blocked |
| BO-02 | RBAC CSKH | CSKH sửa cấu hình game | Bị từ chối; audit ghi lần thử nếu spec yêu cầu | CORE-T43 | blocked |
| BO-03 | RBAC Risk Analyst | Risk xem cảnh báo, không đổi hạn mức | Đúng quyền đọc; ghi bị chặn | CORE-T43 | blocked |
| BO-04 | Mạng nội bộ | Gọi API quản trị từ mạng public | Không vào được | CORE-T43 | blocked |
| BO-05 | Tra cứu user | Tìm theo ID, username, IP | Đúng hồ sơ, lịch sử ván | CORE-T44, CORE-T48 | blocked |
| BO-06 | Khóa tài khoản gian lận | Khóa user đang online | User bị logout, không đặt cược tiếp; audit có trước/sau | CORE-T44 | blocked |
| BO-07 | Mở lại tài khoản | Mở user đã khóa | Đăng nhập lại được | CORE-T44 | blocked |
| BO-08 | Tắt một game | Operator tắt Xóc Đĩa | Sảnh không cho vào; game khác vẫn mở | CORE-T45, CORE-T49, CORE-T35 | blocked |
| BO-09 | Đổi hạn mức bàn | Đổi min/max một mức | Sảnh và bàn nhận hạn mức mới sau hot-reload | CORE-T45, CORE-T49 | blocked |
| BO-10 | Bảo trì từng game | Bật bảo trì Slot | Slot hiện bảo trì; ví và game khác không bị khóa oan | CORE-T45, CORE-T49 | blocked |
| BO-11 | Version và rollback cấu hình | Đổi phí, xem bản cũ, rollback, rồi hot-reload | Bản đang chạy khớp bản đã chọn; có audit | CORE-T45 | blocked |
| BO-12 | Audit không bị xóa từ UI | Operator xem log | Thấy actor, thời điểm, trước/sau | CORE-T43 | blocked |
| BO-13 | Báo cáo không chứa tiền thật | Mở dashboard | Chỉ số xu: CCU, tổng cược/trả, lạm phát, tổng phí, tổng xu lưu thông | CORE-T47, CORE-T50 | blocked |
| BO-14 | Cảnh báo collusion | Hai user PvP chuyển xu / ngồi cùng bàn bất thường | Có cờ trên dashboard rủi ro | CORE-T46, CORE-T50 | blocked |

## 6. Event

Nhiệm vụ, điểm danh, VIP, BXH, cashback. Mọi cộng xu thưởng gọi Ledger với idempotency key.

| ID | Case | Các bước chính | Kỳ vọng | Điều kiện chạy | Trạng thái |
|---|---|---|---|---|---|
| EV-01 | Tiến độ nhiệm vụ sau ván | Chơi đủ điều kiện số ván | Consumer nhận `hand.settled`, tiến độ tăng | CORE-T05, CORE-T39 | blocked |
| EV-02 | Nhận thưởng nhiệm vụ một lần | Bấm nhận, rồi bấm lại cùng user + nhiệm vụ + chu kỳ | Cộng xu đúng một lần | CORE-T39, CORE-T42 | blocked |
| EV-03 | Điểm danh trong ngày | Điểm danh lần đầu | Cộng xu; lần hai cùng ngày bị từ chối | CORE-T40, CORE-T42 | blocked |
| EV-04 | Điểm danh giới hạn thiết bị | Cùng fingerprint điểm danh hai tài khoản | Bị chặn theo thiết bị | CORE-T40 | blocked |
| EV-05 | Điểm danh giới hạn IP | Nhiều tài khoản cùng IP vượt ngưỡng | Bị chặn theo IP | CORE-T40 | blocked |
| EV-06 | Vòng quay | Quay khi đủ điều kiện | Kết quả theo trọng số; xu thưởng qua Ledger | CORE-T40 | blocked |
| EV-07 | Điểm VIP | Settle ván có cược | Điểm VIP tăng theo công thức; không ghi điểm VIP vào sổ cái xu | CORE-T38, CORE-T39 | blocked |
| EV-08 | BXH ngày/tuần | Có điểm thắng | Top 100 và hạng cá nhân cập nhật | CORE-T41, CORE-T42 | blocked |
| EV-09 | Reset chu kỳ ngày/tuần | Qua mốc reset | BXH và nhiệm vụ ngày/tuần về chu kỳ mới | CORE-T38, CORE-T41 | blocked |
| EV-10 | Reset chu kỳ tháng | Qua mốc tháng | VIP/cashback theo kỳ tháng | CORE-T38 | blocked |
| EV-11 | Cashback VIP | Cuối kỳ, user đủ cấp | Cộng hoàn trả đúng một lần; chạy lại cùng kỳ không cộng lần hai | CORE-T55, CORE-T14 | blocked |
| EV-12 | Chip dumping | Hai tài khoản đánh hòa để cày VIP | Không nhận thưởng; có tín hiệu rủi ro nếu rule bật | CORE-T39, CORE-T46 | blocked |
| EV-13 | UI trạng thái nhận thưởng | Mở trang nhiệm vụ | Hiện đã nhận / chưa nhận và cashback theo cấp VIP | CORE-T42 | blocked |

## 7. Thứ tự chạy khi môi trường sẵn

1. Auth đến mức có phiên hợp lệ (AUTH-02, AUTH-04, AUTH-11).
2. Wallet cơ bản (WAL-01 đến WAL-08).
3. WS vào sảnh rồi reconnect (WS-01, WS-05).
4. Một ván mẫu để có `hand.settled`, rồi Event (EV-01, EV-02).
5. Backoffice khóa user và tắt game (BO-06, BO-08), rồi chạy lại Auth/WS với user bị khóa.

Case P0 còn lại chạy sau khi task điều kiện của từng dòng đã lên staging.

## 8. Việc test plan này chưa làm

- Chưa thực thi case. Mọi dòng đang `blocked`.
- Chưa có báo cáo pass/fail.
- Load test 5.000–10.000 CCU thuộc CORE-T25, không nằm trong năm nhóm E2E của CORE-T51.
- Test luật từng game thuộc bộ QA của 9 game, không thay các case lõi ở trên.
