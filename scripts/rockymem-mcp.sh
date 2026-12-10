#!/usr/bin/env bash
# One MCP server, one live store. Cursor/DSH should not fork a .local DB.
set -euo pipefail

bin="${ROCKYMEM_BIN:-$HOME/.local/bin/rockymem}"
if [ ! -x "$bin" ]; then
  echo "rockymem binary not found: $bin (build or install it first)" >&2
  exit 1
fi

export ROCKYMEM_HOME="${ROCKYMEM_HOME:-$HOME/Library/Application Support/rocky-mem}"
# Keep the stdio proxy out of Desktop/Documents so macOS TCC does not ask for
# workspace access on every launch or write.
mkdir -p "$ROCKYMEM_HOME"
cd "$ROCKYMEM_HOME"
# Agent transport is service-only. `rockymem mcp` fails closed when the daemon
# is unreachable; it must never open SQLite itself.
exec "$bin" mcp
