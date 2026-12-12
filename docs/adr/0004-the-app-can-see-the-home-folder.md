# The app can see the home folder

The user chooses the drawings folder from inside the app, with a folder picker. A container can only reach what it was given, so the app is given the user's whole home folder, read-write, at the same path as on the Mac (`/Users/name`), and the picker shows and uses real paths. Before, it was given the drawings folder alone. The alternative that keeps the narrow mount is to ask the user to run `./start.sh --choose-folder` and restart the app for every change, which is what the picker replaces.

## Consequences

A bug or a hostile request to the app could now reach any file in the home folder, where it could only reach the drawings folder before. This is the accepted trade-off. It is limited by:

- The picker's routes only answer the app's own page (the `X-Excalidraw-App` header) on top of the Host and Origin checks, and the port is published on loopback only.
- They take absolute paths and refuse anything outside the home folder: `..`, other roots, NUL, hidden folders, and symlinks that resolve outside (checked on the nearest existing ancestor, like the store).
- They only list directory names and create directories. Drawings, trash, library and icons are read and written only in the folder in use, through the store.
- `HOME_DIR` in `.env` narrows the mount (and what the picker may browse) to any folder that holds the drawings; `./start.sh` refuses a starting folder outside it.

The choice is remembered in a settings file in a Docker volume (see ADR 0003).
