#!/usr/bin/env bash
# Headless Chrome screenshot helper.
#
# Hard rules learned the hard way on macOS:
#   * --use-mock-keychain is mandatory. Without it, Chrome's Safe Storage tries
#     to create a login-keychain entry; when HOME points at a fake tree, macOS
#     raises endless "cannot find a keychain to store Chrome" dialogs.
#   * Never override HOME for a headless Chrome run.
#   * Use a throwaway --user-data-dir and delete it afterwards.
set -euo pipefail

url="${1:?usage: qa-shot.sh <url> <out.png> [width] [height] [scale]}"
out="${2:?usage: qa-shot.sh <url> <out.png> [width] [height] [scale]}"
width="${3:-1440}"
height="${4:-900}"
scale="${5:-1}"

chrome="${CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
profile="$(mktemp -d "$PWD/.local/qa-chrome.XXXXXX")"
trap 'rm -rf "$profile"' EXIT

"$chrome" \
  --headless=new \
  --no-sandbox \
  --disable-gpu \
  --disable-crash-reporter \
  --disable-breakpad \
  --hide-scrollbars \
  --no-first-run \
  --no-default-browser-check \
  --use-mock-keychain \
  --virtual-time-budget=8000 \
  --user-data-dir="$profile" \
  --force-device-scale-factor="$scale" \
  --window-size="$width,$height" \
  --screenshot="$out" \
  "$url"

echo "saved $out (${width}x${height} @${scale}x, mock keychain, no HOME override)"
