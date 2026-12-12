# The filesystem is the only store

Drawings must be ordinary files the user controls, can back up and can open elsewhere. Everything the app knows lives in the drawings folder: drawings are `.excalidraw` files, folders are real directories, and the app's own data (trash, cached icons, library, saved Snippets, the version history, temporary files) sits in a hidden `.excalidraw-app/` directory. The history is a git repository there (see ADR 0005): files too, not a database. There is no database, which would be a second source of truth that drifts whenever files change outside the app.

## Consequences

Concurrency and safety are handled at the file level: writes are atomic, saves state the content hash they were based on, and outside changes have to be detected by polling.

Exports (`Name.excalidraw.svg`, `Name.excalidraw.png`) are written beside their drawing only when the user asks, and are the user's files from then on: the app never updates, moves or deletes them, and the tree, search and history ignore them.

Some things are kept only in memory and rebuilt from the files: the search index (rechecked against each file's modification time and size on every search) and the previews in the Snippets panel. They are caches, not a second store; losing them on a restart costs only the time to rebuild them.

The accepted exceptions are two small interface preferences that the browser remembers in `localStorage`: the path of the last opened drawing (`LAST_OPENED_KEY` in `src/web/workspace.ts`), to reopen it on reload, and whether the sidebar is shown (`SIDEBAR_KEY` in `src/web/useSidebar.ts`). Losing either costs nothing: the app falls back to the default drawing and to a visible sidebar.

A further accepted exception is the settings file (`settings.json`) that remembers which folder the user chose in the app. It lives in a Docker named volume, outside the drawings folder, because the drawings folder is the thing being chosen. It holds one path. If it is lost or its folder is gone, the app falls back to the folder `./start.sh` was given and says so.
