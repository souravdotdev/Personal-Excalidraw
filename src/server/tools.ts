// Claude's tools: one definition of each, shared by both transports. None of
// them deletes, moves or renames files, and none should.
import { McpServer, type CallToolResult, type ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ElementSpec, TreeNode } from "../shared/protocol";
import type { Bridge } from "./bridge";
import { StoreError, type Store } from "./store";
import { summarise } from "./summary";

/** What a tool works with. Only the app's own server has it. */
export interface ToolContext {
  store: Store;
  /** The way to the open tab, which does the drawing. */
  bridge: Bridge;
}

/** How long the tab gets to answer before Claude is told it didn't. */
const TAB_MS = 15_000;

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

const Element: z.ZodType<ElementSpec> = z.strictObject({
  type: z.enum(["rectangle", "ellipse", "diamond", "text", "arrow", "line"]),
  id: z.string().optional().describe("Lets arrows refer to this element. Made up if left out."),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  label: z.string().optional().describe("Words inside a shape, or on an arrow"),
  text: z.string().optional().describe("The content of a free `text` element"),
  start: z.strictObject({ id: z.string() }).optional().describe("Arrow: the element it starts at"),
  end: z.strictObject({ id: z.string() }).optional().describe("Arrow: the element it ends at"),
  points: z.array(z.tuple([z.number(), z.number()])).optional().describe("Line or arrow, relative to x and y"),
  strokeColor: z.string().optional().describe('For example "#1e1e1e"'),
  backgroundColor: z.string().optional().describe('For example "#a5d8ff", or "transparent"'),
  fillStyle: z.enum(["solid", "hachure", "cross-hatch"]).optional(),
  strokeWidth: z.number().optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  roughness: z.number().optional().describe("0 is clean, 1 is hand-drawn"),
  opacity: z.number().min(0).max(100).optional(),
  fontSize: z.number().optional(),
});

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

  create_drawing: tool({
    description:
      "Make a new drawing and show it in the user's open tab. The app has to be open in a browser. " +
      "Fails, changing nothing, if there is already a drawing at that path or the user is in the " +
      "middle of drawing or typing (then try again in a moment). Missing folders are created. " +
      "Coordinates are pixels, y increasing downwards. Give shapes an `id` and name them in an " +
      "arrow's `start` and `end` to connect them; the arrow is placed for you. Take a " +
      "screenshot afterwards to check how it looks.",
    input: z.object({
      path: z.string().describe('Where to put it, ending in .excalidraw, for example "Work/Auth flow.excalidraw"'),
      elements: z.array(Element).max(1000).describe("What to draw"),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run({ path, elements }, { bridge }) {
      return json(await bridge.request("create_drawing", { path, elements }, TAB_MS));
    },
  }),

  screenshot_drawing: tool({
    description:
      "Get a picture (PNG) of a drawing, drawn by the real editor in the user's open tab, so you can " +
      "check how it looks. The app has to be open in a browser. Pass `elementIds` to look at only " +
      "those elements (and their labels). Nothing is opened or changed in the app.",
    input: z.object({
      path: z.string().describe("The drawing's path, as returned by list_drawings"),
      elementIds: z.array(z.string()).min(1).optional().describe("Show only these elements"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run({ path, elementIds }, { bridge }) {
      const { png } = await bridge.request("screenshot_drawing", { path, elementIds }, TAB_MS);
      return { content: [{ type: "image", data: png, mimeType: "image/png" }] };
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
