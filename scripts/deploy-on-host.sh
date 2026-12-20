#!/usr/bin/env bash
# Deploy casino2 on the host using the start path already in this repo:
#   docker compose up -d postgres redis
#   npm ci && schema && npm run build
#   node apps/backoffice/dist/server.js
#   node apps/game-workers/dist/index.js
# Does not install Docker, Node, or a process manager.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command on host: $1" >&2
    exit 1
  fi
}

need docker
need node
need npm

if ! docker compose version >/dev/null 2>&1; then
  echo "docker compose is required on the host" >&2
  exit 1
fi

node_major="$(node -p "process.versions.node.split('.')[0]")"
if [ "$node_major" -lt 22 ]; then
  echo "Node.js 22 or newer is required (found $(node -v))" >&2
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Replace placeholder secrets on the host."
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

mkdir -p run logs

echo "Starting PostgreSQL and Redis from docker-compose.yml"
docker compose up -d --wait postgres redis

apply_schema_if_missing() {
  local table="$1"
  local file="$2"
  local present
  present="$(docker compose exec -T postgres \
    psql -U "${POSTGRES_USER:-casino}" -d "${POSTGRES_DB:-casino}" -tAc \
    "SELECT to_regclass('casino.${table}')")"
  if [ -n "${present//[[:space:]]/}" ]; then
    echo "Schema ${file} already applied (${table} exists)"
    return 0
  fi
  echo "Applying ${file}"
  docker compose exec -T postgres \
    psql -U "${POSTGRES_USER:-casino}" -d "${POSTGRES_DB:-casino}" \
    -v ON_ERROR_STOP=1 -f "/schema/${file}"
}

apply_schema_if_missing users 001_core.sql
apply_schema_if_missing admin_roles 002_admin_rbac.sql
apply_schema_if_missing lotto_periods 003_lotto_periods.sql

echo "Installing dependencies and building workspaces"
npm ci
npm run build

stop_pid() {
  local name="$1"
  local pid_file="run/${name}.pid"
  if [ ! -f "$pid_file" ]; then
    return 0
  fi
  local pid
  pid="$(cat "$pid_file")"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    echo "Stopping ${name} (pid ${pid})"
    kill "$pid" || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      if ! kill -0 "$pid" 2>/dev/null; then
        break
      fi
      sleep 0.2
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -9 "$pid" || true
    fi
  fi
  rm -f "$pid_file"
}

start_node() {
  local name="$1"
  local entry="$2"
  if [ ! -f "$entry" ]; then
    echo "Missing build output: ${entry}" >&2
    exit 1
  fi
  echo "Starting ${name}: node ${entry}"
  nohup node "$entry" >>"logs/${name}.log" 2>&1 &
  echo $! >"run/${name}.pid"
  sleep 0.5
  if ! kill -0 "$(cat "run/${name}.pid")" 2>/dev/null; then
    echo "${name} exited immediately. See logs/${name}.log" >&2
    tail -n 50 "logs/${name}.log" >&2 || true
    exit 1
  fi
}

stop_pid backoffice
stop_pid game-workers
start_node backoffice apps/backoffice/dist/server.js
start_node game-workers apps/game-workers/dist/index.js

echo "Deploy finished in ${ROOT}"
echo "postgres/redis: docker compose"
echo "backoffice pid: $(cat run/backoffice.pid)"
echo "game-workers pid: $(cat run/game-workers.pid)"
