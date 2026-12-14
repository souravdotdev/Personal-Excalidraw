#!/usr/bin/env bash
# Starts Personal Excalidraw and opens it in the browser (unless told --no-open).
set -euo pipefail
cd "$(dirname "$0")"

usage="Usage: ./start.sh [--choose-folder] [--no-open]"
refuse() {
  echo "$usage" >&2
  exit 2
}

choose=false
open_browser=true
for option in "$@"; do
  # Each option counts once, so a repeated one is refused like an unknown one.
  case "$option" in
    --choose-folder) ! $choose || refuse; choose=true ;;
    --no-open) $open_browser || refuse; open_browser=false ;;
    *) refuse ;;
  esac
done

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

# The folder the app can see (HOME_DIR in the environment or .env, else your home
# folder). Docker Compose reads the same setting.
visible_root() {
  local root=${HOME_DIR:-}
  if [ -z "$root" ] && [ -f .env ]; then
    root=$(sed -n 's/^HOME_DIR=//p' .env | tail -n 1 | sed 's/^"\(.*\)"$/\1/; s/^'"'"'\(.*\)'"'"'$/\1/')
  fi
  printf '%s' "${root:-$HOME}"
}

# Fails unless $folder is inside what the app can see.
check_visible() {
  local root real_root real_folder
  root=$(visible_root)
  real_root=$(cd "$root" 2>/dev/null && pwd -P) ||
    fail "The folder the app can see is not there: $root. Fix HOME_DIR in .env."
  real_folder=$(cd "$folder" 2>/dev/null && pwd -P) || return 0
  case "$real_folder/" in
    "$real_root"/*) ;;
    *) fail "$folder is outside $root, the only folder the app can see. Choose a folder inside it, or set HOME_DIR in .env to a folder that contains it." ;;
  esac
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
  # Before remembering it, so that a folder that can't be used isn't kept.
  check_visible
  remember_folder "$folder"
fi
check_visible
export DRAWINGS_DIR="$folder"

# --wait returns only once the app's health check passes.
docker compose up -d --build --wait --wait-timeout 120 ||
  fail "Personal Excalidraw didn't start. See the messages above, or run: docker compose logs"

address=$(docker compose port app 3777)
url="http://localhost:${address##*:}"
echo "Personal Excalidraw is running at $url"
echo "Drawings folder: $DRAWINGS_DIR"
echo "(Starting folder. Once the app is open, you can pick another one in the sidebar, and the app remembers it.)"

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

if $open_browser; then
  open "$url" || echo "Open that address in your browser."
fi
