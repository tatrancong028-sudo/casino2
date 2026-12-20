# CORE-T26 — CSPRNG và Provably Fair

Module dùng chung: [`packages/shared/src/csprng.ts`](../packages/shared/src/csprng.ts), [`packages/shared/src/provably-fair.ts`](../packages/shared/src/provably-fair.ts).

Xu ảo. Kết quả game do server sinh. Client chỉ nhận hash trước phiên và dữ liệu kiểm chứng sau phiên.

## 1. CSPRNG

Mọi byte ngẫu nhiên lấy từ `crypto.randomBytes` / `crypto.randomInt` của Node. Không dùng `Math.random`.

| Hàm | Việc |
|---|---|
| `csprngBytes` | Byte bảo mật |
| `csprngHex` | Server seed, mặc định 32 byte |
| `csprngInt` | Số nguyên đều trong `[min, max)` |

## 2. Cam kết trước phiên

1. Server sinh `serverSeed` bằng CSPRNG.
2. Công khai `serverSeedHash = SHA-256(serverSeed)` **trước** khi user gửi seed.
3. `serverSeed` giữ bí mật đến khi reveal.

`FairRound.commitment()` chỉ trả hash.

## 3. Kết hợp Client Seed và Nonce

```text
digest = HMAC-SHA256(key = serverSeed, message = `${clientSeed}:${nonce}:${cursor}`)
```

`nonce` là số nguyên `>= 0`, tăng theo lượt của cùng một cặp seed. `cursor` tăng khi cần thêm byte.

Số nguyên trong `[0, max)` lấy bằng rejection sampling trên từng cửa sổ 4 byte của digest, tránh lệch modulo.

## 4. User kiểm chứng

Sau phiên, server reveal `serverSeed`, `clientSeed`, `nonce`. User chạy `verifyFairRound` / `verifyFairInt`:

1. Băm lại `serverSeed`, so với hash đã công khai.
2. Tính lại HMAC với client seed và nonce.
3. Với `verifyFairInt`, so kết quả đã công bố.

Sai hash, sai nonce, hoặc sai kết quả thì verify thất bại.

## 5. Việc module này chưa làm

Bộ bài Fisher-Yates (CORE-T29) và engine từng game dùng module này sau.
