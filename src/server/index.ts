import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ErrorCode, MoveRequest } from "../shared/protocol";
import { createStore, StoreError } from "./store";
import { createMcpServer, runTool } from "./tools";

const port = Number(process.env.PORT ?? 3777);
const store = createStore(process.env.DRAWINGS_DIR ?? "/drawings");

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  "invalid-path": 400,
  "invalid-content": 400,
  "not-found": 404,
  exists: 409,
  stale: 412,
  damaged: 422,
  "missing-base": 428,
};

const app = new Hono();

app.onError((error, c) => {
  if (error instanceof StoreError) {
    return c.json({ error: error.code, message: error.message }, STATUS[error.code]);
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

// Claude Code connects here. Each request gets its own MCP server, so there
// are no sessions to keep track of.
const mcp = createMcpHandler(() => createMcpServer((name, args) => runTool(name, args, { store })));
app.all("/mcp", (c) => mcp.fetch(c.req.raw));

// The stdio program Claude Desktop runs forwards its tool calls here.
app.post("/api/tool/:name", async (c) => {
  const args = await c.req.json().catch(() => null);
  return c.json(await runTool(c.req.param("name"), args, { store }));
});

app.use("/*", serveStatic({ root: "./dist/web" }));

const server = serve({ fetch: app.fetch, port }, () => console.log(`Listening on port ${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Let requests in flight finish, so a save isn't cut off.
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
