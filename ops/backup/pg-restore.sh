#!/bin/sh
# CORE-T52 — restore a custom-format dump produced by pg-backup.sh.
# Refuses to run unless CONFIRM_RESTORE=yes. Credentials come from PG* env vars.

set -eu

if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
  echo "Refusing restore. Set CONFIRM_RESTORE=yes and pass the dump path." >&2
  exit 1
fi

DUMP="${1:-}"
if [ -z "$DUMP" ] || [ ! -f "$DUMP" ]; then
  echo "Usage: CONFIRM_RESTORE=yes $0 /path/to/casino-casino-YYYYMMDDTHHMMSSZ.dump" >&2
  exit 1
fi

DUMP_DIR="$(dirname "$DUMP")"
DUMP_BASE="$(basename "$DUMP")"
if [ -f "${DUMP}.sha256" ]; then
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$DUMP_DIR" && sha256sum -c "${DUMP_BASE}.sha256")
  elif command -v shasum >/dev/null 2>&1; then
    expected="$(awk '{print $1}' "${DUMP}.sha256")"
    actual="$(shasum -a 256 "$DUMP" | awk '{print $1}')"
    if [ "$expected" != "$actual" ]; then
      echo "Checksum mismatch for $DUMP" >&2
      exit 1
    fi
  fi
fi

pg_restore --list "$DUMP" >/dev/null
pg_restore --clean --if-exists --no-owner --no-acl --dbname="${PGDATABASE:-casino}" "$DUMP"
echo "Restored $DUMP into ${PGDATABASE:-casino}"
