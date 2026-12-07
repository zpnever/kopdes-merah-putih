#!/usr/bin/env bash
# Menyalakan SEMUA: Docker (Postgres+Redis), API :3001, web-admin :3002, web-public :3000,
# emulator Android, dan Expo (POS mobile).
# Pakai: bun run dev:all   (dari folder app/)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PIDS=()

cleanup() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null; done; pkill -P $$ 2>/dev/null; }
trap cleanup EXIT INT TERM

start_web() { # nama port
  if lsof -iTCP:"$2" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "▶ $1 sudah jalan di :$2"
  else
    echo "▶ $1 → http://localhost:$2 (log: /tmp/kopdes-$1.log)"
    bun --filter "@kopdes/$1" dev >"/tmp/kopdes-$1.log" 2>&1 &
    PIDS+=($!)
  fi
}

start_web web-admin 3002
start_web web-public 3000

# Docker + API + emulator + Expo (lihat dev-pos.sh)
bash scripts/dev-pos.sh
