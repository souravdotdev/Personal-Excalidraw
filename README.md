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

## Development

```sh
npm ci
npx playwright install --only-shell chromium   # once
npm test                                       # typecheck and end-to-end tests
```

The tests need Docker. They use their own containers, ports and temporary
folders, so they don't touch your drawings.
