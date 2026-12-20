#!/bin/sh
# CORE-T52 — self-signed origin certificate for local Compose TLS checks.
# Staging and production must use a Cloudflare Origin CA certificate, not this file.
# Output goes to infra/tls/, which is gitignored except the README.

set -eu

ROOT="$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)"
OUT_DIR="${TLS_DIR:-$ROOT/infra/tls}"
HOST="${ORIGIN_HOSTNAME:-staging.casino2.example}"

mkdir -p "$OUT_DIR"

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl not found" >&2
  exit 1
fi

openssl req -x509 -newkey rsa:2048 -sha256 -days 30 -nodes \
  -keyout "$OUT_DIR/origin.key" \
  -out "$OUT_DIR/origin.pem" \
  -subj "/CN=${HOST}" \
  -addext "subjectAltName=DNS:${HOST},DNS:localhost,IP:127.0.0.1"

chmod 600 "$OUT_DIR/origin.key"
chmod 644 "$OUT_DIR/origin.pem"
echo "Wrote $OUT_DIR/origin.pem and origin.key for ${HOST}"
