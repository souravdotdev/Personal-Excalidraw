import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  APP_HEADER,
  EXPORT_FORMATS,
  type ErrorCode,
  type ExportFormat,
  type ExportRequest,
  type MoveRequest,
} from "../shared/protocol";
import { createBridge } from "./bridge";
import { parseCodeSource, renderCode, warmUp } from "./code-snippet";
import { createIconify, IconifyUnreachable } from "./iconify";
import { createIcons } from "./icons";
import { guardUpgrades, securityGuard } from "./security";
import { createFolders } from "./folders";
import { HistoryUnavailable } from "./history";
import { createSavedSnippets } from "./saved-snippets";
import { createSearch } from "./search";
import { StoreError } from "./store";
import { createMcpServer, runTool } from "./tools";

const port = Number(process.env.PORT ?? 3777);
const drawingsDir = process.env.DRAWINGS_DIR ?? "/drawings";
// Announced to the tabs through the bridge, which needs the server first.
const folders = await createFolders({
  root: process.env.BROWSE_ROOT ?? drawingsDir,
  initial: drawingsDir,
  settingsDir: process.env.SETTINGS_DIR ?? "/settings",
  onChange: (folder) => bridge.announce({ type: "folder", path: folder.path }),
});
// Follows the folder in use, so everything below switches with it.
const { store, history } = folders;
const iconify = createIconify(process.env.ICONIFY_URL ?? "https://api.iconify.design");
const icons = createIcons("./dist/icons", iconify, store);
const savedSnippets = createSavedSnippets(store);

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  "invalid-path": 400,
  "invalid-content": 400,
  "not-found": 404,
  exists: 409,
  stale: 412,
  damaged: 422,
  "missing-base": 428,
  unreachable: 502,
  // Not 404, which the app takes to mean that the one drawing was removed.
  "no-drawings-folder": 503,
};

const app = new Hono();

// First, so that every route is covered.
app.use(securityGuard);

app.onError((error, c) => {
  if (error instanceof StoreError) {
    return c.json({ error: error.code, message: error.message }, STATUS[error.code]);
  }
  if (error instanceof HistoryUnavailable) {
    return c.json({ message: error.message }, 503);
  }
  if (error instanceof IconifyUnreachable) {
    return c.json({ error: "unreachable", message: error.message }, STATUS.unreachable);
  }
  console.error(error);
  return c.json({ message: "Something went wrong on the server" }, 500);
});

const pathOf = (c: Context) => c.req.query("path") ?? "";

app.get("/api/health", (c) => c.json({ status: "ok" }));

app.get("/api/tree", async (c) => c.json({ children: await store.tree() }));

app.get("/api/drawing",async (c) => {
  const { content, hash } = await store.read(pathOf(c));
  return c.body(content, 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ETag: `"${hash}"`,
  });
});

app.put("/api/drawing", async (c) => {
  const baseHash = c.req.header("If-Match")?.replaceAll('"', "");
  if (!baseHash) {
    const message = "A save must state the content hash it is based on, in If-Match";
    return c.json({ error: "missing-base", message }, 428);
  }
  return c.json(await store.save(pathOf(c), await c.req.text(), baseHash));
});

app.post("/api/drawing",async (c) => c.json(await store.create(pathOf(c), await c.req.text()), 201));

app.post("/api/folder", async (c) => {
  await store.createFolder(pathOf(c));
  return c.body(null, 201);
});

app.post("/api/move", async (c) => {
  const body = await c.req.json<Partial<MoveRequest> | null>().catch(() => null);
  const { from, to } = body ?? {};
  if (typeof from !== "string" || typeof to !== "string") {
    return c.json({ error: "invalid-content", message: "A move needs `from` and `to`" }, 400);
  }
  await store.move(from, to);
  return c.json({});
});

app.get("/api/library", async (c) => {
  const content = (await store.readLibrary()) ?? JSON.stringify({ type: "excalidrawlib", version: 2, libraryItems: [] });
  return c.body(content, 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
});

app.put("/api/library", async (c) => {
  await store.saveLibrary(await c.req.text());
  return c.json({});
});

app.post("/api/drawing/pre-edit-copy", async (c) => c.json(await store.copyBeforeEdit(pathOf(c))));

app.get("/api/trash", async (c) => c.json({ entries: await store.listTrash() }));

app.post("/api/trash", async (c) => c.json(await store.moveToTrash(pathOf(c)), 201));

app.post("/api/trash/:id/restore", async (c) => c.json(await store.restore(c.req.param("id"))));

app.delete("/api/trash/:id", async (c) => {
  await store.deleteFromTrash(c.req.param("id"));
  return c.json({});
});

app.delete("/api/trash", async (c) => {
  await store.emptyTrash();
  return c.json({});
});

/** A whole number from the query string, within bounds. */
const numberOf = (c: Context, name: string, fallback: number, max: number) =>
  Math.min(Math.max(Math.trunc(Number(c.req.query(name) ?? fallback)) || 0, 0), max);

/**
 * Whether the app's own page made the request. Only then may Iconify be asked,
 * so that no other website can make this app contact it with a plain GET.
 */
const fromApp = (c: Context) => c.req.header(APP_HEADER) !== undefined;

/** The folder picker's routes only answer the app's own page. */
const appOnly: MiddlewareHandler = async (c, next) => {
  if (!fromApp(c)) return c.json({ message: "Only the app itself may do this" }, 403);
  await next();
};

app.use("/api/browse/*", appOnly);
app.use("/api/browse", appOnly);
app.use("/api/drawings-folder", appOnly);
app.use("/api/snippets/*", appOnly);
app.use("/api/duplicate", appOnly);

app.post("/api/duplicate", async (c) => c.json(await store.duplicate(pathOf(c)), 201));

app.use("/api/history", appOnly);
app.use("/api/history/*", appOnly);

app.get("/api/history/status", (c) => c.json(history.status()));

app.post("/api/history/keep", async (c) => {
  await history.keep("Kept before restoring a version");
  return c.body(null, 204);
});

app.post("/api/history/tidy", async (c) => c.json(await history.tidy()));

app.get("/api/history", async (c) => c.json({ versions: await history.versions(pathOf(c)) }));

app.get("/api/history/version", async (c) =>
  c.body(await history.read(pathOf(c), c.req.query("id") ?? ""), 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  }),
);

app.get("/api/browse", async (c) => c.json(await folders.list(c.req.query("path"))));

app.post("/api/browse/folder", async (c) => {
  const body = await c.req.json<{ parent?: unknown; name?: unknown } | null>().catch(() => null);
  return c.json(await folders.create(body?.parent, body?.name), 201);
});

app.get("/api/drawings-folder", (c) => c.json(folders.describe()));

/** The search index of the folder in use. A new folder starts a new index. */
let search = { folder: folders.describe().path, index: createSearch(store) };
function currentSearch() {
  const folder = folders.describe().path;
  if (search.folder !== folder) search = { folder, index: createSearch(store) };
  return search.index;
}

app.use("/api/search", appOnly);

app.get("/api/search", async (c) => c.json({ results: await currentSearch().search(c.req.query("q") ?? "") }));

app.use("/api/export", appOnly);

app.get("/api/export", async (c) => c.json({ existing: await store.exportsOf(pathOf(c), EXPORT_FORMATS) }));

const isFormat = (value: unknown): value is ExportFormat => EXPORT_FORMATS.includes(value as ExportFormat);

app.post("/api/export", async (c) => {
  const body = await c.req.json<Partial<ExportRequest> | null>().catch(() => null);
  const files = Array.isArray(body?.files) ? body.files : [];
  const formats = files.map((file) => file?.format);
  const valid =
    files.length > 0 &&
    files.every((file) => isFormat(file?.format) && typeof file.base64 === "string") &&
    new Set(formats).size === formats.length;
  if (!valid) {
    return c.json({ error: "invalid-content", message: "An export needs one or more files, each in a different format" }, 400);
  }
  const decoded = files.map(({ format, base64 }) => ({ format, bytes: Buffer.from(base64, "base64") }));
  return c.json({ written: await store.writeExports(pathOf(c), decoded, body?.replace === true) });
});

app.put("/api/drawings-folder", async (c) => {
  const body = await c.req.json<{ path?: unknown } | null>().catch(() => null);
  return c.json(await folders.choose(body?.path));
});

const noIcon = (c: Context, id: string) => c.json({ error: "not-found", message: `No icon called ${id}` }, 404);

app.post("/api/icons/keep", async (c) => {
  const id = c.req.query("id") ?? "";
  return (await icons.keep(id)) ? c.body(null, 204) : noIcon(c, id);
});

app.get("/api/icons/svg", async (c) => {
  const id = c.req.query("id") ?? "";
  const svg = await icons.svg(id, { remote: fromApp(c) });
  if (svg === null) return noIcon(c, id);
  return c.body(svg, 200, {
    "Content-Type": "image/svg+xml; charset=utf-8",
    // Icons only change when the app is rebuilt.
    "Cache-Control": "private, max-age=86400",
    // An SVG opened as a page of its own must not be able to run anything.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    "X-Content-Type-Options": "nosniff",
  });
});

app.get("/api/icons/elements", async (c) => {
  const id = c.req.query("id") ?? "";
  const shape = await icons.shape(id);
  if (shape === null) return c.json({ error: "not-found", message: `No shape called ${id}` }, 404);
  return c.json(shape);
});

app.get("/api/icons/categories", async (c) => c.json(await icons.categories()));

app.get("/api/icons/search", async (c) =>
  c.json(
    await icons.search({
      query: c.req.query("q") ?? "",
      category: c.req.query("category") ?? "",
      offset: numberOf(c, "offset", 0, Number.MAX_SAFE_INTEGER),
      limit: numberOf(c, "limit", 60, 200),
      remote: fromApp(c),
    }),
  ),
);

// Draws a code snippet's picture. The app's own page asks, and puts it in the drawing.
app.post("/api/snippets/code", async (c) => {
  const { svg } = await renderCode(parseCodeSource(await c.req.json().catch(() => null)));
  return c.body(svg, 200, {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": "no-store",
    // An SVG opened as a page of its own must not be able to run anything.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:; sandbox",
    "X-Content-Type-Options": "nosniff",
  });
});

// The Snippets panel's collection, in the folder in use.
app.use("/api/snippets", appOnly);

app.get("/api/snippets", async (c) => c.json({ snippets: await savedSnippets.list() }));

app.post("/api/snippets", async (c) => c.json(await savedSnippets.create(await c.req.json().catch(() => null)), 201));

app.patch("/api/snippets/:id", async (c) =>
  c.json(await savedSnippets.update(c.req.param("id"), await c.req.json().catch(() => null))),
);

app.delete("/api/snippets/:id", async (c) => {
  await savedSnippets.remove(c.req.param("id"));
  return c.json({});
});

// Claude Code connects here. Each request gets its own MCP server, so there
// are no sessions to keep track of.
const context = () => ({ store, bridge, icons });
const mcp = createMcpHandler(() => createMcpServer((name, args) => runTool(name, args, context())));
app.all("/mcp", (c) => mcp.fetch(c.req.raw));

// The stdio program Claude Desktop runs forwards its tool calls here.
app.post("/api/tool/:name", async (c) => {
  const args = await c.req.json().catch(() => null);
  return c.json(await runTool(c.req.param("name"), args, context()));
});

// Told nothing, a browser guesses how long it may keep the page, and an installed
// app then opens the old one after an update. The built files in /assets are
// named after their content, so a kept one is never out of date.
app.use(
  "/*",
  serveStatic({
    root: "./dist/web",
    onFound: (_path, c) => {
      if (!c.req.path.startsWith("/assets/")) c.header("Cache-Control", "no-store");
    },
  }),
);

const server = serve({ fetch: app.fetch, port }, () => console.log(`Listening on port ${port}`));
warmUp();
guardUpgrades(server as Server);
const bridge = createBridge(server as Server);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    // Open WebSockets would keep the server from closing.
    bridge.close();
    // However slow git is, the app is gone within the time allowed to close.
    setTimeout(() => process.exit(0), 3000).unref();
    // Changes waiting for a quiet moment are kept first. It never fails.
    await history.record("Kept when the app stopped");
    // Let requests in flight finish, so a save isn't cut off, and keep what
    // they saved too.
    server.close(() => void history.record("Kept when the app stopped").then(() => process.exit(0)));
  });
}
