# Origin TLS material

Do not commit certificates or private keys.

| File | Việc |
|---|---|
| `origin.pem` | Chứng chỉ origin (Cloudflare Origin CA trên staging/production) |
| `origin.key` | Khóa riêng origin |

Local Compose:

```bash
sh ops/tls/gen-origin-dev-cert.sh
```

Trên host thật, đặt Origin CA cert vào hai file trên. Chi tiết: [`docs/staging.md`](../../docs/staging.md).
