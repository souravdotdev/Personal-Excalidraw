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

fail() {
  echo "$1" >&2
  exit 1
}

command -v docker >/dev/null ||
  fail "Docker isn't installed. Install OrbStack or Docker Desktop, open it, then run ./start.sh again."
docker info >/dev/null 2>&1 ||
  fail "Docker isn't running. Open OrbStack or Docker Desktop, wait for it to start, then run ./start.sh again."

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

# Shows the macOS folder dialog and sets $folder, or exits if the user cancels.
ask_for_folder() {
  local errors
  errors=$(mktemp)
  if ! folder=$(osascript -e 'POSIX path of (choose folder with prompt "Choose the folder to keep your drawings in")' 2>"$errors"); then
    # -128 is AppleScript's "the user pressed Cancel".
    if grep -q -- '-128' "$errors"; then
      rm -f "$errors"
      echo "No folder chosen, so nothing was changed."
      exit 0
    fi
    echo "Couldn't show the folder dialog:" >&2
    cat "$errors" >&2
    rm -f "$errors"
    exit 1
  fi
  rm -f "$errors"
  folder="${folder%/}"
}

folder=$(saved_folder)
if [ -n "$folder" ] && [ ! -d "$folder" ]; then
  echo "Your drawings folder is no longer there: $folder"
  choose=true
fi
if $choose || [ -z "$folder" ]; then
  ask_for_folder
  remember_folder "$folder"
fi
export DRAWINGS_DIR="$folder"

# --wait returns only once the app's health check passes.
docker compose up -d --build --wait --wait-timeout 120 ||
  fail "Personal Excalidraw didn't start. See the messages above, or run: docker compose logs"

address=$(docker compose port app 3777)
url="http://localhost:${address##*:}"
echo "Personal Excalidraw is running at $url"
echo "Drawings folder: $DRAWINGS_DIR"

# Claude Desktop doesn't search the shell's PATH, so it needs Docker's full path.
container=$(docker compose ps --format '{{.Name}}' app)
cat <<EOF

To let Claude read, create, edit and look at your drawings:
(Undo with Cmd+Z reverses an edit while the drawing stays open. After that, the
copy of the drawing that Claude's edit put in the trash is the way back.)

Claude Code: run this once.
  claude mcp add --transport http --scope user excalidraw $url/mcp

Claude Desktop: open Settings > Developer > Edit Config, add this, then restart Claude Desktop.
{
  "mcpServers": {
    "excalidraw": {
      "command": "$(command -v docker)",
      "args": ["exec", "-i", "$container", "node", "/app/dist/mcp-stdio.js"]
    }
  }
}

EOF

open "$url" || echo "Open that address in your browser."
