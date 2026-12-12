// A stand-in for api.iconify.design, so that no test depends on the internet.
// Its responses have the shape of the real ones.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const SETS: Record<string, { name: string; license: { title: string; spdx: string } }> = {
  mdi: { name: "Material Design Icons", license: { title: "Apache 2.0", spdx: "Apache-2.0" } },
  "game-icons": { name: "Game Icons", license: { title: "CC BY 3.0", spdx: "CC-BY-3.0" } },
};

export async function startIconifyStub() {
  /** What goes inside each icon's <svg> element, by id. Tests may add their own. */
  const icons: Record<string, string> = {
    "mdi:narwhal": '<path fill="currentColor" d="M22 5l-1 3v7h-6l-2 7H7l1-8l6-5z"/>',
    "game-icons:narwhal": '<path d="M2 2h20v9H2z"/>',
  };
  /** Path and query of every request received. */
  const requests: string[] = [];

  const server = createServer((request, response) => {
    requests.push(request.url!);
    const url = new URL(request.url!, "http://stub");
    const send = (body: unknown) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const setsOf = (prefixes: string[]) =>
      Object.fromEntries(prefixes.filter((p) => SETS[p]).map((p) => [p, SETS[p]]));

    if (url.pathname === "/search") {
      const query = url.searchParams.get("query")!.toLowerCase();
      const found = Object.keys(icons).filter((id) => id.split(":")[1].includes(query));
      return send({ icons: found, total: found.length, collections: setsOf(found.map((id) => id.split(":")[0])) });
    }
    if (url.pathname === "/collections") return send(setsOf(url.searchParams.get("prefixes")!.split(",")));

    const prefix = url.pathname.match(/^\/([^/]+)\.json$/)?.[1];
    // The real service answers an unknown set with a bare 404, with status 200.
    if (!prefix || !SETS[prefix]) return send(404);
    const names = url.searchParams.get("icons")!.split(",");
    const known = names.filter((name) => icons[`${prefix}:${name}`]);
    send({
      prefix,
      width: 24,
      height: 24,
      icons: Object.fromEntries(known.map((name) => [name, { body: icons[`${prefix}:${name}`] }])),
      not_found: names.filter((name) => !known.includes(name)),
    });
  });
  // Containers reach the Mac's loopback interface as host.docker.internal.
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    /** Where a container finds the stub. */
    url: `http://host.docker.internal:${(server.address() as AddressInfo).port}`,
    icons,
    requests,
    /** From now on Iconify can't be reached, as when the Mac is offline. */
    async stop() {
      if (!server.listening) return;
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export type IconifyStub = Awaited<ReturnType<typeof startIconifyStub>>;
