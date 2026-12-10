#!/usr/bin/env bash
# Build, install and sign the local CLI/daemon with a stable identity.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="${ROCKYMEM_BIN:-$HOME/.local/bin/rockymem}"
IDENTITY="${ROCKYMEM_CODESIGN_IDENTITY:-}"

if [ -z "$IDENTITY" ]; then
  IDENTITY="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application:.*\)"/\1/p' | head -1)"
fi
if [ -z "$IDENTITY" ]; then
  echo "No Developer ID Application identity found. Set ROCKYMEM_CODESIGN_IDENTITY." >&2
  exit 1
fi

mkdir -p "$(dirname "$BIN")"
install -m 0755 "$ROOT/bin/rockymem" "$BIN"
codesign --force --options runtime --sign "$IDENTITY" --identifier "com.rocky-mem.cli" "$BIN"
codesign --verify --strict --verbose=2 "$BIN"
echo "installed $BIN"
codesign -d -r- "$BIN" 2>&1 | sed 's/^/  /'

# Existing launchd jobs restart on the next service install; kickstart is
# tolerant for workstations that only use the MCP stdio proxy.
launchctl kickstart -k "gui/$(id -u)/com.rocky-mem.serve" 2>/dev/null || true
