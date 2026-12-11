#!/usr/bin/env bash
# Starts Personal Excalidraw and opens it in the browser.
set -euo pipefail
cd "$(dirname "$0")"

folder=$(osascript -e 'POSIX path of (choose folder with prompt "Choose the folder to keep your drawings in")')
export DRAWINGS_DIR="${folder%/}"

docker compose up -d --build --wait --wait-timeout 120

address=$(docker compose port app 3777)
url="http://localhost:${address##*:}"
open "$url"
echo "Personal Excalidraw is running at $url"
