# Personal Excalidraw

Excalidraw that runs in Docker on your Mac and keeps your drawings as ordinary
`.excalidraw` files in a folder you choose.

## Start

You need [OrbStack](https://orbstack.dev/) or [Docker Desktop](https://www.docker.com/products/docker-desktop/), running.

```sh
./start.sh
```

The first run asks you to choose your **drawings folder**, the only folder on
your Mac the app can see. It then builds the app, starts it and opens
<http://localhost:3777> in your browser. The first build takes a few minutes.

Keep the drawings folder **out of iCloud Drive**. iCloud can remove local copies
of files to save space and can create sync conflicts. If "Desktop & Documents
Folders" is turned on in your iCloud settings, avoid those two folders as well.

Later runs reuse your choice. The app also comes back by itself when Docker
restarts, unless you stopped it.

| To | Run |
| --- | --- |
| Start, or apply an update | `./start.sh` |
| Use a different drawings folder | `./start.sh --choose-folder` |
| Stop | `docker compose down` |

Choosing a different folder doesn't move or delete anything in the old one.

The chosen path is stored in `.env`, which git ignores. To use another port, add
a line such as `APP_PORT=4000` to that file and run `./start.sh` again.

## Shapes and your library

The system design and wireframe shapes come from MIT-licensed community
libraries. Their authors and the licence are listed in
[assets/libraries/ATTRIBUTION.md](assets/libraries/ATTRIBUTION.md).

Your own Excalidraw library is saved in your drawings folder, as
`.excalidraw-app/library.excalidrawlib`.

## Connect Claude

Claude Code and Claude Desktop can list your drawings and read what's in them,
using your existing Claude plan. They can't delete, move or rename anything.
The app has to be running. `./start.sh` prints these instructions with the right
values for your Mac.

### Claude Code

Run this once:

```sh
claude mcp add --transport http --scope user excalidraw http://localhost:3777/mcp
```

`claude mcp list` should then show `excalidraw` as connected. If you change the
port, run `claude mcp remove --scope user excalidraw` and add it again.

### Claude Desktop

1. Open **Settings > Developer > Edit Config**. This opens
   `~/Library/Application Support/Claude/claude_desktop_config.json`.
2. Add the `excalidraw` server. If the file already has an `mcpServers` entry,
   add `excalidraw` inside it.

   ```json
   {
     "mcpServers": {
       "excalidraw": {
         "command": "/usr/local/bin/docker",
         "args": ["exec", "-i", "personal-excalidraw", "node", "/app/dist/mcp-stdio.js"]
       }
     }
   }
   ```

   `command` must be Docker's full path. If yours differs, use what
   `which docker` prints.
3. Quit Claude Desktop and open it again.

Then ask either one something like "What drawings do I have?" or "Explain my
auth flow diagram".

## Development

```sh
npm ci
npx playwright install --only-shell chromium   # once
npm test                                       # typecheck and end-to-end tests
```

The tests need Docker. They use their own containers, ports and temporary
folders, so they don't touch your drawings.
