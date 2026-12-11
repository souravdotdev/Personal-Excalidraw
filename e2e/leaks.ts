import type { BrowserContext } from "@playwright/test";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

const isExternal = (url: URL) => /^(https?|wss?):$/.test(url.protocol) && !LOCAL.has(url.hostname);

/**
 * Collects everything a page in this context does that would involve the
 * outside world: a request beyond localhost, or anything its content security
 * policy had to block. External requests are also cut off, as if the network
 * were down.
 */
export async function watchForLeaks(context: BrowserContext): Promise<string[]> {
  const leaks: string[] = [];

  context.on("request", (request) => {
    if (isExternal(new URL(request.url()))) leaks.push(`request to ${request.url()}`);
  });
  context.on("page", (page) => {
    page.on("websocket", (socket) => {
      if (isExternal(new URL(socket.url()))) leaks.push(`WebSocket to ${socket.url()}`);
    });
  });
  // Covers workers too, which don't fire the document event below.
  context.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) leaks.push(message.text());
  });
  await context.exposeFunction("reportPolicyViolation", (violation: string) => leaks.push(violation));
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as any).reportPolicyViolation(`policy violation: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  await context.route(isExternal, (route) => route.abort("internetdisconnected"));

  return leaks;
}
