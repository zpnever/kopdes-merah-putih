#!/usr/bin/env bash
# Menyalakan semua yang dibutuhkan POS mobile: Docker (Postgres+Redis), API, emulator, Expo.
# Pakai: bun run dev:pos   (dari folder app/)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PATH="$PATH:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools"
AVD_NAME="${AVD_NAME:-$(emulator -list-avds 2>/dev/null | head -1)}"
PIDS=()

kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null || true); do kill_tree "$child"; done
  kill -TERM "$1" 2>/dev/null || true
}
cleanup() { for p in "${PIDS[@]:-}"; do kill_tree "$p"; done; }
trap cleanup EXIT INT TERM

echo "▶ [1/4] Docker (Postgres + Redis)"
if ! docker info >/dev/null 2>&1; then
  echo "  Docker belum jalan, membuka Docker Desktop..."
  open -a Docker
  until docker info >/dev/null 2>&1; do sleep 2; done
fi
docker compose up -d postgres redis

echo "▶ [2/4] API (port 3001)"
if curl -s -m 2 localhost:3001/health >/dev/null; then
  echo "  API sudah jalan."
else
  bun --filter @kopdes/api dev >/tmp/kopdes-api.log 2>&1 &
  PIDS+=($!)
  until curl -s -m 2 localhost:3001/health >/dev/null; do sleep 1; done
  echo "  API siap (log: /tmp/kopdes-api.log)"
fi

echo "▶ [3/4] Emulator Android: ${AVD_NAME:-<tidak ada AVD>}"
if [ -z "$(adb devices | sed 1d | grep -w device)" ]; then
  if [ -z "$AVD_NAME" ]; then echo "  Tidak ada AVD. Buat dulu di Android Studio."; exit 1; fi
  nohup emulator -avd "$AVD_NAME" >/tmp/kopdes-emulator.log 2>&1 &
  adb wait-for-device
  until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
fi
echo "  Emulator siap."

echo "▶ [4/4] Expo (POS mobile)"
cd apps/pos-mobile
bunx expo start --android
