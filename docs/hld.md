# CORE-T01 — Kiến trúc tổng thể hệ thống (HLD)

Website game giải trí dùng **xu ảo**. Xu không quy đổi thành tiền thật. Hệ thống không có cổng nạp, rút, hay thanh toán tiền thật.

Tài liệu này vẽ sơ đồ mức cao: API Gateway, WS Gateway, Game Workers, Ledger Service, Redis, PostgreSQL, Message Queue. Sơ đồ Mermaid nằm trong file này.

## 1. Phạm vi

Sáu module lõi:

| Mã | Module |
|---|---|
| CORE-01 | Tài khoản, Bảo mật & Chống gian lận |
| CORE-02 | Ví Xu Ảo & Sổ cái (Double-Entry Ledger) |
| CORE-03 | Realtime Gateway & Sảnh (Lobby) |
| CORE-04 | Game Engine chung, RNG & Provably Fair |
| CORE-05 | Sự kiện, Nhiệm vụ, VIP & Bảng xếp hạng |
| CORE-06 | Backoffice CMS, Quản trị rủi ro & Báo cáo |

Chín game:

| Mã | Game | Nhóm |
|---|---|---|
| GAME-01 | Tài Xỉu | Game phiên (House) |
| GAME-02 | Slot | Game độc lập (RNG) |
| GAME-03 | Baccarat | Game phiên (House) |
| GAME-04 | Poker (Texas Hold'em) | Game đối kháng (PvP) |
| GAME-05 | Tiến Lên Miền Nam | Game đối kháng (PvP) |
| GAME-06 | Ba Cây | Game đối kháng (PvP) |
| GAME-07 | Xóc Đĩa | Game phiên (House) |
| GAME-08 | Lô Đề giải trí | Kỳ quay / xổ số ảo |
| GAME-09 | Bầu Cua | Game phiên (House) |

Ngoài phạm vi HLD này: tiền thật, KYC ngân hàng, cổng thanh toán, và các task chi tiết sau CORE-T01 (ERD, repo, API, UI game).

## 2. Kiểu kiến trúc

Khuyến nghị **modular monolith có ranh giới service rõ**, triển khai được như một cụm process ngay từ đầu, rồi tách thành microservice khi tải yêu cầu.

Các hộp trên sơ đồ là ranh giới logic bắt buộc. Ở bản đầu, API Gateway, WS Gateway, Ledger Service và Game Workers có thể chạy trong cùng repo và cùng mạng nội bộ. Ranh giới gọi nhau bằng API nội bộ hoặc Message Queue, không chia sẻ bảng ghi của nhau.

Lý do chọn modular monolith trước:

- Sổ cái xu cần giao dịch ACID trên PostgreSQL. Một Ledger Service là nguồn sự thật.
- Game phiên cần đồng hồ phiên chung và broadcast. Một lớp Game Workers đủ cho 9 game.
- Đội nhỏ. Tách microservice ngay làm tăng vận hành mà chưa có tải đo được.

Khi CCU tăng, tách trước: WS Gateway, rồi từng nhóm Game Worker (phiên / PvP / Slot / Lô Đề). Ledger vẫn giữ một service.

## 3. Sơ đồ tổng thể

```mermaid
flowchart TB
  subgraph clients [Client]
    Web["Web Desktop / Mobile"]
    AdminUI["Backoffice UI"]
  end

  subgraph edge [Cổng vào]
    APIGW["API Gateway<br/>REST, JWT, rate limit"]
    WSGW["WS Gateway<br/>WebSocket, heartbeat"]
  end

  subgraph core [Dịch vụ lõi]
    Auth["Account & Auth<br/>CORE-01"]
    Ledger["Ledger Service<br/>CORE-02"]
    Lobby["Lobby & Social<br/>CORE-03"]
    Engine["Game Engine / RNG<br/>CORE-04"]
    Events["Event, Quest, VIP<br/>CORE-05"]
    CMS["Backoffice & Risk<br/>CORE-06"]
  end

  subgraph workers [Game Workers]
    House["Worker phiên<br/>Tài Xỉu, Baccarat, Xóc Đĩa, Bầu Cua"]
    PvP["Worker PvP<br/>Poker, Tiến Lên, Ba Cây"]
    SlotW["Worker Slot"]
    Lotto["Worker Lô Đề"]
  end

  subgraph data [Hạ tầng dữ liệu]
    PG[("PostgreSQL<br/>user, ledger, lịch sử ván")]
    Redis[("Redis<br/>session, pub/sub, presence, BXH")]
    MQ[["Message Queue<br/>sự kiện kết thúc ván"]]
  end

  Web --> APIGW
  Web --> WSGW
  AdminUI --> APIGW

  APIGW --> Auth
  APIGW --> Ledger
  APIGW --> Lobby
  APIGW --> Events
  APIGW --> CMS
  APIGW --> SlotW
  APIGW --> Lotto

  WSGW --> Lobby
  WSGW --> House
  WSGW --> PvP
  WSGW --> Redis

  Auth --> PG
  Auth --> Redis
  Ledger --> PG
  Ledger --> Redis
  Lobby --> Redis
  CMS --> PG
  CMS --> Redis

  House --> Engine
  PvP --> Engine
  SlotW --> Engine
  Lotto --> Engine

  House --> Ledger
  PvP --> Ledger
  SlotW --> Ledger
  Lotto --> Ledger

  House --> MQ
  PvP --> MQ
  SlotW --> MQ
  Lotto --> MQ
  MQ --> Events
  Events --> Ledger
  Events --> Redis
```

Hộp bắt buộc theo acceptance CORE-T01 đều có trên sơ đồ: **API Gateway**, **WS Gateway**, **Game Workers**, **Ledger Service**, **Redis**, **PostgreSQL**, **Message Queue**.

## 4. Vai trò từng thành phần

### 4.1 API Gateway

Cổng REST cho đăng ký, đăng nhập, hồ sơ, ví, lịch sử, Slot, Lô Đề và Backoffice.

- Kiểm tra JWT Access Token.
- Rate limit theo IP, user và device fingerprint bằng Redis.
- Chuyển request tới module nội bộ. Client không gọi thẳng PostgreSQL hay Ledger.

### 4.2 WS Gateway

Cổng WebSocket cho sảnh và các game realtime.

- Xác thực JWT khi mở kết nối.
- Heartbeat, phát hiện rớt mạng, graceful shutdown.
- Fan-out tin nhắn qua Redis Pub/Sub để nhiều node WS gửi được tới một user, một bàn, hoặc toàn sảnh.
- Không tự trừ xu. Lệnh đặt cược đi từ WS Gateway sang Game Worker, rồi Game Worker gọi Ledger.

### 4.3 Game Workers

Mỗi nhóm game có worker giữ state phiên hoặc bàn:

| Worker | Game | State chính |
|---|---|---|
| Worker phiên | Tài Xỉu, Baccarat, Xóc Đĩa, Bầu Cua | FSM: betting → locking → revealing → payout |
| Worker PvP | Poker, Tiến Lên, Ba Cây | Phòng, ghế, lượt, matchmaking |
| Worker Slot | Slot | Một request / một user, state Free Spins |
| Worker Lô Đề | Lô Đề | Kỳ quay, cut-off, batch settlement |

Worker gọi Game Engine để lấy kết quả CSPRNG / Provably Fair và bộ bài. Worker gọi Ledger để lock, hoàn, hoặc trả xu. Sau khi ván đóng, worker phát sự kiện lên Message Queue.

### 4.4 Ledger Service

Nguồn sự thật của xu ảo. Mọi cộng trừ đi qua service này.

- Tài khoản logic: Available, Locked, Fee, Jackpot.
- Bút toán kép, transaction ACID, khóa dòng, Idempotency Key.
- Luồng xu khi chơi: lock khi đặt → deduct / refund / payout khi kết thúc → ghi lịch sử.
- Cache số dư đọc trên Redis. Số dư đúng nằm ở PostgreSQL. Job đối soát so cache với sổ cái.

Không có luồng nạp tiền hay rút tiền. Xu vào hệ thống từ thưởng tân thủ, điểm danh, nhiệm vụ, và các nguồn xu ảo khác do backoffice cấu hình.

### 4.5 Redis

- Session đăng nhập và single session.
- Rate limit.
- Presence, số người online, state bàn nóng.
- Pub/Sub giữa WS Gateway và Game Workers.
- Sorted Set cho bảng xếp hạng.
- Cache bảng cầu và cấu hình game hot-reload.

Redis không phải sổ cái. Mất Redis thì mất cache và presence; số dư phục hồi từ PostgreSQL.

### 4.6 PostgreSQL

Kho bền vững:

- Tài khoản, thiết bị, lịch sử đăng nhập.
- Sổ cái và số dư.
- Lịch sử ván, vé Lô Đề, cấu hình game, audit admin.

Báo cáo nặng đọc từ replica hoặc kho báo cáo ở giai đoạn sau. HLD này chưa tách kho đó thành hộp bắt buộc; CORE-06 vẫn đọc được từ PostgreSQL lúc đầu, với điều kiện không để query báo cáo khóa DB game.

### 4.7 Message Queue

Hàng đợi sự kiện sau khi ván kết thúc, ví dụ `hand.settled`.

Consumer CORE-05 cộng tiến độ nhiệm vụ và điểm VIP bất đồng bộ. Batch settlement của game đông người cũng có thể đi qua queue theo lô. Queue không giữ số dư.

Công nghệ cụ thể (Kafka hoặc RabbitMQ) chốt ở task hạ tầng sau. HLD chỉ yêu cầu có Message Queue giữa Game Workers và consumer sự kiện.

## 5. Luồng chính

### 5.1 Đăng nhập

```mermaid
sequenceDiagram
  actor U as Người chơi
  participant G as API Gateway
  participant A as Account and Auth
  participant R as Redis
  participant W as WS Gateway

  U->>G: Đăng nhập username, email hoặc SĐT
  G->>A: Xác thực mật khẩu
  A->>A: Kiểm tra 2FA nếu đang bật
  A-->>U: Yêu cầu OTP khi cần
  U->>G: Gửi OTP
  A->>R: Ghi session, đá phiên cũ
  A-->>U: Access token và refresh token
  U->>W: Mở WebSocket kèm JWT
  W-->>U: Vào sảnh
```

Đăng nhập OAuth đi cùng cổng API Gateway. Sau khi nhà cung cấp xác thực, Account & Auth liên kết hoặc tạo tài khoản rồi cấp token như đăng nhập thường.

### 5.2 Đặt cược và trả xu

```mermaid
sequenceDiagram
  actor U as Người chơi
  participant W as WS Gateway
  participant K as Game Worker
  participant L as Ledger Service
  participant P as PostgreSQL
  participant Q as Message Queue
  participant E as Event Consumer

  U->>W: Đặt cược
  W->>K: Lệnh cược
  K->>L: Lock xu, idempotency key
  L->>P: Ghi bút toán và số dư
  L-->>K: Lock thành công
  K-->>W: Xác nhận cược
  W-->>U: Cập nhật bàn
  K->>K: Hết giờ, sinh kết quả, tính thưởng
  K->>L: Payout hoặc refund
  L->>P: Ghi sổ cái
  K->>Q: hand.settled
  Q->>E: Cộng nhiệm vụ và VIP
  K-->>W: Kết quả phiên
  W-->>U: Broadcast kết quả và số dư
```

### 5.3 Slot

Client gọi API Gateway. Worker Slot lock xu, quay, trả kết quả, rồi phát `hand.settled`. Không cần FSM phiên chung.

### 5.4 Lô Đề

Worker Lô Đề mở kỳ, khóa nhận vé tại cut-off, sinh hoặc nhập kết quả, rồi settlement theo lô qua Ledger. Sự kiện kết thúc kỳ đi Message Queue giống các game khác.

## 6. Ranh giới module

| Module | Được ghi | Được đọc | Không được làm |
|---|---|---|---|
| Account & Auth | User, session, thiết bị | Redis session | Sửa số dư |
| Ledger | Sổ cái, số dư | — | Sinh kết quả game |
| Game Workers | State phiên / bàn | Cấu hình game | Ghi sổ cái trực tiếp |
| Lobby | Presence, chat sau này | Danh sách game | Đổi kết quả ván |
| Event / VIP | Tiến độ, điểm VIP | Sự kiện queue | Cộng xu ngoài Ledger |
| Backoffice | Cấu hình, khóa tài khoản | Báo cáo, audit | Bỏ qua audit log |

Mọi lần cộng xu thưởng đều gọi Ledger với idempotency key. Chạy lại cùng sự kiện không cộng lần hai.

## 7. Bảo mật mức HLD

- Mật khẩu băm Argon2 hoặc bcrypt.
- JWT ngắn hạn, refresh token thu hồi được.
- Một phiên đăng nhập tại một thời điểm.
- Rate limit và chống brute-force tại API Gateway.
- OTP khi tài khoản bật 2FA, và khi quên mật khẩu.
- RNG chỉ chạy trên server. Client chỉ nhận kết quả và dữ liệu kiểm chứng Provably Fair.
- API quản trị tách khỏi mặt người chơi. Chi tiết mạng nội bộ thuộc task RBAC sau.

## 8. Khả năng mở rộng

| Thành phần | Cách scale |
|---|---|
| API Gateway, WS Gateway | Nhiều instance, không giữ state phiên game |
| Game Worker phiên | Một owner cho mỗi phiên; Redis giữ state nóng |
| Game Worker PvP | Một owner cho mỗi bàn |
| Ledger | Scale đọc; ghi tuần tự theo tài khoản |
| PostgreSQL | Primary ghi, replica đọc |
| Redis | Pub/Sub và cache; persistence theo nhu cầu session |
| Message Queue | Thêm consumer |

Mục tiêu tải cụ thể (ví dụ 5.000–10.000 CCU) thuộc task load test, không thuộc HLD này.

## 9. Quyết định để các task sau bám theo

1. Xu ảo là đơn vị duy nhất. Không thiết kế ví tiền thật.
2. Ledger Service là nơi duy nhất đổi số dư.
3. Game Worker là nơi duy nhất đổi state ván.
4. Client realtime đi WS Gateway. Client còn lại đi API Gateway.
5. Sự kiện sau ván đi Message Queue.
6. PostgreSQL giữ dữ liệu bền. Redis giữ state nóng và phát tin.
7. Chín game dùng chung Auth, Ledger, Gateway, RNG và bộ bài. Luật từng game nằm trong worker của game đó.

## 10. Việc HLD này chưa làm

- ERD chi tiết (CORE-T02).
- Cấu trúc repo, Docker, CI (CORE-T03).
- Cài queue (CORE-T05). PostgreSQL, Redis, PgBouncer: [`docs/infra.md`](infra.md).
- API đăng nhập: [`docs/auth-api.md`](auth-api.md). UI nối form: CORE-T10.
- WS Gateway JWT, heartbeat, graceful shutdown và Redis Pub/Sub: [`docs/ws-gateway.md`](ws-gateway.md).
- FSM phiên BETTING → LOCKING → REVEALING → PAYOUT: [`docs/session-fsm.md`](session-fsm.md).
- Room Manager PvP, matchmaking, mức cược, số dư tối thiểu, Zombie Room: [`docs/pvp-rooms.md`](pvp-rooms.md).

Prototype đăng nhập và design system nằm ở task CORE-T09 và CORE-T33, tách khỏi tài liệu kiến trúc này.
