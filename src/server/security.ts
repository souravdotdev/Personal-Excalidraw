/**
 * Keeps everything outside this machine away from the app. The port is only
 * published on loopback, but the user's own browser can be made to send
 * requests to it by any website, so each request is checked too.
 */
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
 * page's origin on every request that can change something; tools such as
 * Claude Code send none.
 */
function refusal(method: string, host: string | undefined, origin: string | undefined): string | undefined {
  if (!host || !LOCAL_HOST.test(host)) return "This app only answers to localhost";
  if (!READ_ONLY.has(method) && origin !== undefined && origin !== `http://${host.toLowerCase()}`) {
    return "Requests from other origins are not allowed";
  }
}

/** Register before any route, so it applies to all of them. */
export const securityGuard: MiddlewareHandler = async (c, next) => {
  const message = refusal(c.req.method, c.req.header("Host"), c.req.header("Origin"));
  if (message) return c.json({ message }, 403);
  await next();
};
