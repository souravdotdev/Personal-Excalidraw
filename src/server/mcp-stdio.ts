// How Claude Desktop connects: it runs this inside the container with
// `docker exec -i` and speaks MCP over stdin and stdout, so nothing else may
// be written to stdout. Tool calls are forwarded to the app's server, which is
// the one process that works with the drawings.
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMcpServer, failure } from "./tools";

const app = `http://127.0.0.1:${process.env.PORT ?? 3777}`;

serveStdio(() =>
  createMcpServer(async (name, args) => {
    try {
      const response = await fetch(`${app}/api/tool/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      console.error(error);
      return failure("Couldn't reach Personal Excalidraw. Ask the user to check that it is running.");
    }
  }),
);
