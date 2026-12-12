// Connects to the app the way Claude does, with the MCP client SDK.
import { Client, StreamableHTTPClientTransport, type Transport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { App } from "./fixtures";

export async function connect(transport: Transport): Promise<Client> {
  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

/** As Claude Code connects: HTTP on localhost. */
export const connectOverHttp = (app: App) =>
  connect(new StreamableHTTPClientTransport(new URL(`${app.url}/mcp`)));

/** As Claude Desktop connects: stdio, to a program run inside the container. */
export const connectOverStdio = (app: App) =>
  connect(
    new StdioClientTransport({
      command: "docker",
      args: ["exec", "-i", app.container, "node", "/app/dist/mcp-stdio.js"],
      // Which Docker to talk to can depend on the environment.
      env: process.env as Record<string, string>,
    }),
  );

/** Calls a tool and returns its text, with whether the tool reported an error. */
export async function callTool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  return { text, isError: result.isError ?? false };
}

/** Calls a tool that is expected to return a PNG, and gives its width and height. */
export async function pictureOf(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const image = result.content.find((block) => block.type === "image");
  if (result.isError || !image || image.type !== "image") {
    throw new Error(`${name} gave no picture: ${JSON.stringify(result.content)}`);
  }
  const bytes = Buffer.from(image.data, "base64");
  // A PNG starts with its signature, then the header chunk with the size.
  const signature = bytes.subarray(0, 8).toString("hex");
  return {
    mimeType: image.mimeType,
    bytes,
    isPng: signature === "89504e470d0a1a0a",
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

/** Calls a tool that is expected to succeed, and parses the JSON it returns. */
export async function resultOf(client: Client, name: string, args: Record<string, unknown> = {}) {
  const { text, isError } = await callTool(client, name, args);
  if (isError) throw new Error(`${name} failed: ${text}`);
  return JSON.parse(text);
}
