import { request, type OutgoingHttpHeaders } from "node:http";

/**
 * A request with full control over its headers: `fetch` won't let a test set
 * Host. Resolves with the status, 101 if the connection was upgraded.
 */
export function rawStatus(url: string, headers: OutgoingHttpHeaders, method = "GET"): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers, agent: false, timeout: 5000 });
    req.on("response", (response) => {
      response.resume();
      resolve(response.statusCode!);
    });
    req.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve(response.statusCode!);
    });
    req.on("timeout", () => req.destroy(new Error("no answer")));
    req.on("error", reject);
    req.end();
  });
}
