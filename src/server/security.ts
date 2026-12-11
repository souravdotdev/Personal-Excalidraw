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

/** Why a request is refused, or undefined if it may go ahead. */
function refusal(host: string | undefined): string | undefined {
  if (!host || !LOCAL_HOST.test(host)) return "This app only answers to localhost";
}

/** Register before any route, so it applies to all of them. */
export const securityGuard: MiddlewareHandler = async (c, next) => {
  const message = refusal(c.req.header("Host"));
  if (message) return c.json({ message }, 403);
  await next();
};
