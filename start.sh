#!/usr/bin/env bash
# Starts Personal Excalidraw and opens it in the browser.
set -euo pipefail
cd "$(dirname "$0")"

usage="Usage: ./start.sh [--choose-folder]"
choose=false
case "$*" in
  "") ;;
  --choose-folder) choose=true ;;
  *)
    echo "$usage" >&2
    exit 2
    ;;
esac

# The chosen folder is remembered in .env, which Docker Compose also reads, so
# plain `docker compose` commands work too. Git ignores the file.
saved_folder() {
  [ -f .env ] || return 0
  sed -n 's/^DRAWINGS_DIR="\(.*\)"$/\1/p' .env | sed 's/\\\(.\)/\1/g'
}

# Replaces the remembered folder, keeping any other settings in .env.
remember_folder() {
  local others escaped
  others=$(grep -v '^DRAWINGS_DIR=' .env 2>/dev/null || true)
  escaped=$(printf '%s' "$1" | sed 's/[\\"$]/\\&/g')
  {
    [ -z "$others" ] || printf '%s\n' "$others"
    printf 'DRAWINGS_DIR="%s"\n' "$escaped"
  } >.env
}

folder=$(saved_folder)
if $choose || [ -z "$folder" ]; then
  folder=$(osascript -e 'POSIX path of (choose folder with prompt "Choose the folder to keep your drawings in")')
  folder="${folder%/}"
  remember_folder "$folder"
fi
export DRAWINGS_DIR="$folder"

docker compose up -d --build --wait --wait-timeout 120

address=$(docker compose port app 3777)
url="http://localhost:${address##*:}"
open "$url"
echo "Personal Excalidraw is running at $url"
