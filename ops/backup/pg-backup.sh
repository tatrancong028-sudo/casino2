#!/bin/sh
# CORE-T52 — automated PostgreSQL logical backup.
# Credentials come from libpq env vars (PGHOST, PGUSER, PGPASSWORD, PGDATABASE).
# Never put passwords in this file.

set -eu

BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
BACKUP_KEEP_MIN="${BACKUP_KEEP_MIN:-3}"
PGDATABASE="${PGDATABASE:-casino}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PREFIX="casino-${PGDATABASE}"
PARTIAL="${BACKUP_DIR}/.${PREFIX}-${STAMP}.partial"
FINAL="${BACKUP_DIR}/${PREFIX}-${STAMP}.dump"

mkdir -p "$BACKUP_DIR"

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "pg_dump not found" >&2
  exit 1
fi
if ! command -v pg_restore >/dev/null 2>&1; then
  echo "pg_restore not found" >&2
  exit 1
fi

pg_dump --format=custom --compress=9 --no-owner --no-acl --file="$PARTIAL"
pg_restore --list "$PARTIAL" >/dev/null

SIZE="$(wc -c < "$PARTIAL" | tr -d ' ')"
if [ "$SIZE" -lt 100 ]; then
  echo "Backup too small (${SIZE} bytes)" >&2
  rm -f "$PARTIAL"
  exit 1
fi

mv "$PARTIAL" "$FINAL"

BASE="$(basename "$FINAL")"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "$BACKUP_DIR" && sha256sum "$BASE" > "${BASE}.sha256")
elif command -v shasum >/dev/null 2>&1; then
  (cd "$BACKUP_DIR" && shasum -a 256 "$BASE" > "${BASE}.sha256")
fi

# Keep the newest BACKUP_KEEP_MIN dumps. Older dumps past retention are removed.
count=0
# shellcheck disable=SC2045
for dump in $(ls -1t "$BACKUP_DIR"/${PREFIX}-*.dump 2>/dev/null); do
  count=$((count + 1))
  if [ "$count" -le "$BACKUP_KEEP_MIN" ]; then
    continue
  fi
  if [ -n "$(find "$dump" -mtime +"$BACKUP_RETENTION_DAYS" 2>/dev/null)" ]; then
    rm -f "$dump" "${dump}.sha256"
  fi
done

if [ -n "${WAL_ARCHIVE_DIR:-}" ] && [ -d "$WAL_ARCHIVE_DIR" ]; then
  find "$WAL_ARCHIVE_DIR" -type f -mtime +"$BACKUP_RETENTION_DAYS" -delete
fi

echo "Wrote $FINAL ($SIZE bytes)"
