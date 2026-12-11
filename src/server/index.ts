import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ErrorCode, MoveRequest } from "../shared/protocol";
import { createIconify, IconifyUnreachable } from "./iconify";
import { createIcons } from "./icons";
import { guardUpgrades, securityGuard } from "./security";
import { createStore, StoreError } from "./store";

const port = Number(process.env.PORT ?? 3777);
const store = createStore(process.env.DRAWINGS_DIR ?? "/drawings");
const iconify = createIconify(process.env.ICONIFY_URL ?? "https://api.iconify.design");
const icons = createIcons("./dist/icons", iconify, store);

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  "invalid-path": 400,
  "invalid-content": 400,
  "not-found": 404,
  exists: 409,
  stale: 412,
  damaged: 422,
  "missing-base": 428,
  unreachable: 502,
};

const app = new Hono();

// First, so that every route is covered.
app.use(securityGuard);

app.onError((error, c) => {
  if (error instanceof StoreError) {
    return c.json({ error: error.code, message: error.message }, STATUS[error.code]);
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

/** A whole number from the query string, within bounds. */
const numberOf = (c: Context, name: string, fallback: number, max: number) =>
  Math.min(Math.max(Math.trunc(Number(c.req.query(name) ?? fallback)) || 0, 0), max);

const noIcon = (c: Context, id: string) => c.json({ error: "not-found", message: `No icon called ${id}` }, 404);

app.post("/api/icons/keep", async (c) => {
  const id = c.req.query("id") ?? "";
  return (await icons.keep(id)) ? c.body(null, 204) : noIcon(c, id);
});

app.get("/api/icons/svg", async (c) => {
  const id = c.req.query("id") ?? "";
  const svg = await icons.svg(id);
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

app.get("/api/icons/categories", async (c) => c.json(await icons.categories()));

app.get("/api/icons/search", async (c) =>
  c.json(
    await icons.search({
      query: c.req.query("q") ?? "",
      category: c.req.query("category") ?? "",
      offset: numberOf(c, "offset", 0, Number.MAX_SAFE_INTEGER),
      limit: numberOf(c, "limit", 60, 200),
    }),
  ),
);

app.use("/*", serveStatic({ root: "./dist/web" }));

const server = serve({ fetch: app.fetch, port }, () => console.log(`Listening on port ${port}`));
guardUpgrades(server as Server);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Let requests in flight finish, so a save isn't cut off.
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
