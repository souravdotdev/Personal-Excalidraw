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

## AWS and Azure icons

These two sets are not part of this repository. The build downloads them from the
official [AWS](https://aws.amazon.com/architecture/icons/) and
[Azure](https://learn.microsoft.com/en-us/azure/architecture/icons/) pages and
checks each archive against a known checksum.

By building the app you accept their terms, which belong to Amazon and Microsoft:

- AWS allows customers and partners to use its icons to create architecture
  diagrams, and in materials such as whitepapers, presentations and posters.
- Microsoft permits the Azure icons in architectural diagrams, training
  materials and documentation only, and reserves all other rights. Don't crop,
  flip, rotate or reshape them, or use them to represent your own product.

**Don't push the built image to a registry** or otherwise share it: that would
redistribute the icons.

If a download fails, the build prints a warning and the app works without that
set. The result is cached, so to try again run:

```sh
docker compose build --no-cache
./start.sh
```

## Development

```sh
npm ci
npx playwright install --only-shell chromium   # once
npm test                                       # typecheck and end-to-end tests
```

The tests need Docker, and an internet connection to download the AWS and Azure
icons. They use their own containers, ports and temporary folders, so they don't
touch your drawings.
