// Claude's tools: one definition of each, shared by both transports. None of
// them deletes, moves or renames files, and none should.
import { McpServer, type CallToolResult, type ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { TreeNode } from "../shared/protocol";
import { StoreError, type Store } from "./store";
import { summarise } from "./summary";

/** What a tool works with. Only the app's own server has it. */
export interface ToolContext {
  store: Store;
}

interface Tool<Input extends z.ZodObject = z.ZodObject> {
  description: string;
  input: Input;
  annotations: ToolAnnotations;
  run(args: z.output<Input>, context: ToolContext): Promise<CallToolResult>;
}

/** Ties the type of `run`'s arguments to the input schema. */
const tool = <Input extends z.ZodObject>(definition: Tool<Input>) => definition as unknown as Tool;

const json = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});

export const failure = (message: string): CallToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

const flatten = (nodes: TreeNode[]): TreeNode[] =>
  nodes.flatMap((node) => [node, ...(node.type === "folder" ? flatten(node.children) : [])]);

const TOOLS: Record<string, Tool> = {
  list_drawings: tool({
    description:
      "List every folder and drawing in the user's drawings folder. Paths are relative to it; " +
      "pass a drawing's path to the other tools.",
    input: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(_args, { store }) {
      const nodes = flatten(await store.tree());
      const paths = (type: TreeNode["type"]) =>
        nodes.filter((node) => node.type === type).map((node) => node.path);
      return json({ folders: paths("folder"), drawings: paths("drawing") });
    },
  }),

  read_drawing: tool({
    description:
      "Read a drawing. Returns a summary: its shapes with their labels, its free text, and its " +
      "arrows with the ids of the elements they connect (`from` and `to`). Coordinates are in " +
      "pixels, with y increasing downwards. Ask for `full` detail only when you need styling or " +
      "other properties the summary leaves out.",
    input: z.object({
      path: z.string().describe("The drawing's path, as returned by list_drawings"),
      detail: z
        .enum(["summary", "full"])
        .default("summary")
        .describe("`full` returns the drawing file's content, minus the data of embedded images"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run({ path, detail }, { store }) {
      const drawing = JSON.parse((await store.read(path)).content);
      if (detail === "summary") return json({ path, ...summarise(drawing.elements) });
      return json(withoutImageData(drawing));
    },
  }),
};

/** Images are stored as base64, which is useless to read and can be megabytes long. */
function withoutImageData(drawing: { files?: Record<string, { dataURL?: string }> }) {
  const files = Object.entries(drawing.files ?? {}).map(([id, { dataURL: _, ...rest }]) => [id, rest]);
  return { ...drawing, files: Object.fromEntries(files) };
}

/** Runs a tool in the app's own server. */
export async function runTool(name: string, args: unknown, context: ToolContext): Promise<CallToolResult> {
  const found = TOOLS[name];
  if (!found) return failure(`There is no tool called ${name}`);
  const parsed = found.input.safeParse(args);
  if (!parsed.success) return failure(z.prettifyError(parsed.error));
  try {
    return await found.run(parsed.data, context);
  } catch (error) {
    // A StoreError is an ordinary refusal, such as a path with no drawing.
    if (!(error instanceof StoreError)) console.error(error);
    return failure(error instanceof Error ? error.message : "Something went wrong");
  }
}

/** An MCP server offering every tool. `run` decides where a call is carried out. */
export function createMcpServer(run: (name: string, args: unknown) => Promise<CallToolResult>): McpServer {
  const server = new McpServer({ name: "excalidraw", version: "0.1.0" });
  for (const [name, { description, input, annotations }] of Object.entries(TOOLS)) {
    server.registerTool(name, { description, inputSchema: input, annotations }, (args) => run(name, args));
  }
  return server;
}
