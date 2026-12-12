# The filesystem is the only store

Drawings must be ordinary files the user controls, can back up and can open elsewhere. Everything the app knows lives in the drawings folder: drawings are `.excalidraw` files, folders are real directories, and the app's own data (trash, cached icons, library, temporary files) sits in a hidden `.excalidraw-app/` directory. There is no database, which would be a second source of truth that drifts whenever files change outside the app.

## Consequences

Concurrency and safety are handled at the file level: writes are atomic, saves state the content hash they were based on, and outside changes have to be detected by polling.

The one accepted exception is the path of the last opened drawing, which the browser remembers in `localStorage` (`LAST_OPENED_KEY` in `src/web/workspace.ts`) to reopen it on reload: losing it costs nothing, since the app falls back to the default drawing.
