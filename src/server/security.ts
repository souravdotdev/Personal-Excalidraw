/**
 * Keeps everything outside this machine away from the app. The port is only
 * published on loopback, but the user's own browser can be made to send
 * requests to it by any website, so each request is checked too.
 */
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import type { MiddlewareHandler } from "hono";

/**
 * The names the app is reached by, on any port. A website that points its own
 * domain at 127.0.0.1 (DNS rebinding) still sends that domain as Host.
 */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** Methods that only read. A browser lets no other site see the answer. */
const READ_ONLY = new Set(["GET", "HEAD"]);

/**
 * Why a request is refused, or undefined if it may go ahead. Browsers name the
 * page's origin on every WebSocket and every request that can change something;
 * tools such as Claude Code send none.
 */
function refusal(readOnly: boolean, host: string | undefined, origin: string | undefined): string | undefined {
  if (!host || !LOCAL_HOST.test(host)) return "This app only answers to localhost";
  if (!readOnly && origin !== undefined && origin !== `http://${host.toLowerCase()}`) {
    return "Requests from other origins are not allowed";
  }
}

/**
 * Sent with every response: a page from this app can load nothing from anywhere
 * else. The editor needs inline styles, data: images for its own icons, data:
 * and blob: URLs for images in drawings, and WebAssembly to resize them
 * ('wasm-unsafe-eval' allows that without allowing eval).
 */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const HEADERS = {
  // Links the user follows don't say where they came from.
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

/** Register before any route, so it applies to all of them. */
export const securityGuard: MiddlewareHandler = async (c, next) => {
  const message = refusal(READ_ONLY.has(c.req.method), c.req.header("Host"), c.req.header("Origin"));
  if (message) return c.json({ message }, 403);
  await next();
  // Added to any policy the route set. Browsers enforce all of them, so a route
  // can only be stricter.
  c.res.headers.append("Content-Security-Policy", POLICY);
  for (const [name, value] of Object.entries(HEADERS)) c.res.headers.set(name, value);
};

/**
 * WebSocket handshakes don't go through the middleware. This runs ahead of
 * every other "upgrade" listener and closes the connections it refuses, so a
 * WebSocket server attached to `server` never accepts them.
 */
export function guardUpgrades(server: Pick<Server, "prependListener" | "listenerCount">) {
  server.prependListener("upgrade", (request: IncomingMessage, socket: Duplex) => {
    const { host, origin } = request.headers;
    if (refusal(false, host, origin)) return hangUp(socket, "403 Forbidden");
    // No WebSocket server is listening.
    if (server.listenerCount("upgrade") === 1) hangUp(socket, "404 Not Found");
  });
}

function hangUp(socket: Duplex, status: string) {
  socket.on("error", () => {});
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy());
}
