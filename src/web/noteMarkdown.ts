/**
 * What the Note editor can hold, and how a Note's Markdown is read into it and
 * written back. A Note is kept as Markdown, so editing one part of it must not
 * lose another: where Tiptap's own Markdown handling would, it is replaced here.
 */
import { Node, type Extensions, type JSONContent, type MarkdownRendererHelpers, type MarkdownToken } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Document } from "@tiptap/extension-document";
import { Link } from "@tiptap/extension-link";
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

/**
 * A block kept exactly as typed: raw HTML, which the card draws as the text it
 * is, and the definitions that reference links and footnotes point to.
 */
const Literal = Node.create({
  name: "literal",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  parseHTML: () => [{ tag: "div[data-literal]", preserveWhitespace: "full" }],
  renderHTML: () => ["div", { "data-literal": "" }, 0],
  renderMarkdown: (node, h) => h.renderChildren(node.content ?? []),
});

const picture = (token: MarkdownToken, alt: string): JSONContent => ({
  type: "picture",
  attrs: { markdown: token.raw, alt },
});

/** A picture's Markdown, shown as the card draws it: by its words. Nothing is loaded. */
const Picture = Node.create({
  name: "picture",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({
    markdown: { default: "", parseHTML: (element) => element.getAttribute("data-picture"), renderHTML: () => ({}) },
    alt: { default: "", parseHTML: (element) => element.getAttribute("data-alt"), renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: "span[data-picture]" }],
  renderHTML: ({ node }) => [
    "span",
    { "data-picture": node.attrs.markdown, "data-alt": node.attrs.alt },
    node.attrs.alt || "picture",
  ],
  markdownTokenName: "image",
  parseMarkdown: (token) => picture(token, token.text ?? ""),
  renderMarkdown: (node) => node.attrs?.markdown ?? "",
});

const NoteLink = Link.extend({
  // A picture that is a link is kept whole: an atom can't carry the link's Markdown.
  parseMarkdown(token, helpers) {
    const image = token.tokens?.find((child) => child.type === "image");
    if (image) return picture(token, image.text ?? "");
    return this.parent!(token, helpers);
  },
  renderMarkdown(node, helpers) {
    const href: string = node.attrs?.href ?? "";
    const title: string = node.attrs?.title ?? "";
    // A space would end the address early.
    const target = /\s/.test(href) ? `<${href}>` : href;
    const text = helpers.renderChildren(node);
    return title ? `[${text}](${target} "${title.replaceAll('"', '\\"')}")` : `[${text}](${target})`;
  },
});

const NoteCodeBlock = CodeBlock.extend({
  renderMarkdown(node, helpers) {
    const text = node.content ? helpers.renderChildren(node.content) : "";
    // Longer than any run of backticks inside, so the block doesn't end early.
    const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
    const fence = "`".repeat(longest + 1);
    return `${fence}${node.attrs?.language ?? ""}\n${text}\n${fence}`;
  },
});

/** Escapes what would turn a line of a paragraph into a heading, list, quote or rule. */
const escapeLineStart = (line: string) =>
  line
    .replace(/^( {0,3})(?=#{1,6}(?:\s|$)|[-+](?:\s|$)|>|=+\s*$|--+\s*$|[|:][\s|:-]*-[\s|:-]*$)/, "$1\\")
    .replace(/^( {0,3}\d{1,9})(?=[.)](?:\s|$))/, "$1\\");

const NoteParagraph = Paragraph.extend({
  // Tiptap lifts a picture that is alone out of its paragraph, where ours, being inline, can't be.
  parseMarkdown(token, helpers) {
    if (!token.tokens?.some((child) => child.type === "image" || child.type === "link")) {
      return this.parent!(token, helpers);
    }
    return { type: "paragraph", content: helpers.parseInline(token.tokens) };
  },
  renderMarkdown(node, helpers, context) {
    const markdown: string = this.parent!(node, helpers, context);
    if (context.parentType === "tableCell" || context.parentType === "tableHeader") return markdown;
    return markdown.split("\n").map(escapeLineStart).join("\n");
  },
});

/**
 * Whether a list's items stand apart, a blank line between them, which the card
 * draws with more room than a tight list's.
 */
const loose = {
  default: false,
  parseHTML: (element: HTMLElement) => element.hasAttribute("data-loose"),
  renderHTML: (attributes: Record<string, any>) => (attributes.loose ? { "data-loose": "" } : {}),
};

const renderList = (node: JSONContent, helpers: MarkdownRendererHelpers) =>
  helpers.renderChildren(node.content ?? [], node.attrs?.loose ? "\n\n" : "\n");

/** A tight list written with dashes: a bullet list or a task list. */
const isDashList = (node: JSONContent | undefined) =>
  (node?.type === "bulletList" || node?.type === "taskList") && !node.attrs?.loose;

/** Blocks as Markdown, a blank line apart unless `tight` puts one on the very next line. */
const joinBlocks = (
  blocks: JSONContent[],
  helpers: MarkdownRendererHelpers,
  tight: (previous: JSONContent, block: JSONContent) => boolean,
) =>
  blocks.reduce((markdown, block, index) => {
    const separator = index === 0 ? "" : tight(blocks[index - 1], block) ? "\n" : "\n\n";
    return `${markdown}${separator}${helpers.renderChild!(block, index)}`;
  }, "");

const NoteDocument = Document.extend({
  // A bullet list and a task list side by side are one list in Markdown, and stay tight unless either is loose.
  renderMarkdown: (node, helpers) =>
    joinBlocks(
      node.content ?? [],
      helpers,
      (previous, block) => isDashList(previous) && isDashList(block) && previous.type !== block.type,
    ),
});

/** Whether a block can follow a paragraph on the very next line without becoming part of it. */
const interrupts = (node: JSONContent) =>
  node.type === "bulletList" ||
  node.type === "taskList" ||
  node.type === "codeBlock" ||
  node.type === "blockquote" ||
  (node.type === "orderedList" && (node.attrs?.start ?? 1) === 1);

/**
 * A list item's blocks behind its marker. Tiptap puts each on the next line,
 * which would fold a second paragraph, a definition or a rule into the first.
 */
function listItem(node: JSONContent, helpers: MarkdownRendererHelpers, marker: string, indent: number, apart: boolean) {
  let blocks = node.content ?? [];
  // An item that starts with a quote or a table was given an empty paragraph, which would detach it.
  if (blocks.length > 1 && blocks[0].type === "paragraph" && !blocks[0].content?.length) blocks = blocks.slice(1);
  // In a loose list a blank line goes here too: an only item has nowhere else to show that it is.
  const body = joinBlocks(
    blocks,
    helpers,
    (previous, block) =>
      !apart && ((previous.type === "paragraph" && interrupts(block)) || (isDashList(previous) && isDashList(block))),
  );
  return marker + body.replace(/\n(?=.)/g, `\n${" ".repeat(indent)}`);
}

const NoteListItem = ListItem.extend({
  content: "block+",
  parseMarkdown(token, helpers) {
    const [first, second, ...rest] = token.tokens ?? [];
    // A numbered item has no checkbox to tick: the box is text, as on the card.
    if (first?.type === "checkbox") {
      const text = { type: "text", raw: second?.raw, tokens: [first, ...(second?.tokens ?? [])] };
      return { type: "listItem", content: helpers.parseBlockChildren!([text, ...rest]) };
    }
    // Tiptap reads a heading that starts an item as a paragraph; the card draws it as a heading.
    if (first?.type !== "heading") return this.parent!(token, helpers);
    return { type: "listItem", content: helpers.parseBlockChildren!(token.tokens!) };
  },
  renderMarkdown(node, helpers, context) {
    const start: number = context.meta?.parentAttrs?.start ?? 1;
    const marker = context.parentType === "orderedList" ? `${start + context.index!}. ` : "- ";
    return listItem(node, helpers, marker, marker.length, !!context.meta?.parentAttrs?.loose);
  },
});

const NoteOrderedList = OrderedList.extend({
  // Tiptap's own tokenizer takes an item's first line for plain text, whatever it starts
  // with. Without it, numbered items are read as bulleted ones are, and as the card reads them.
  markdownTokenizer: null as unknown as undefined,
  parseMarkdown(token, helpers) {
    if (token.type !== "list" || !token.ordered) return [];
    const start: number = token.start || 1;
    const attrs = { start, loose: !!token.loose };
    return { type: "orderedList", attrs, content: helpers.parseChildren(token.items ?? []) };
  },
  addAttributes() {
    return { ...this.parent?.(), loose };
  },
  renderMarkdown: renderList,
});

const NoteBulletList = BulletList.extend({
  parseMarkdown(token, helpers) {
    if (token.type !== "list" || token.ordered) return [];
    return { type: "bulletList", attrs: { loose: !!token.loose }, content: helpers.parseChildren(token.items ?? []) };
  },
  addAttributes() {
    return { ...this.parent?.(), loose };
  },
  renderMarkdown: renderList,
});

const tasks = TaskList.config.markdownTokenizer!;

const NoteTaskList = TaskList.extend({
  // Tiptap's own tokenizer stops at a blank line, and so never sees that a list goes on beyond it.
  markdownTokenizer: {
    ...tasks,
    tokenize(source, tokens, lexer) {
      const list = tasks.tokenize(source, tokens, lexer);
      if (list && /^[ \t]*\n\s*[-+*][ \t]/.test(source.slice(list.raw!.length))) list.loose = true;
      return list;
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("taskList", { loose: !!token.loose }, helpers.parseChildren(token.items ?? [])),
  addAttributes() {
    return { ...this.parent?.(), loose };
  },
  renderMarkdown: renderList,
});

const NoteTaskItem = TaskItem.extend({
  renderMarkdown: (node, helpers, context) =>
    listItem(node, helpers, `- [${node.attrs?.checked ? "x" : " "}] `, 2, !!context.meta?.parentAttrs?.loose),
});

const NoteTable = Table.extend({
  renderMarkdown(node, helpers, context) {
    return (this.parent!(node, helpers, context) as string).trim();
  },
});

export const noteExtensions: Extensions = [
  // Markdown has no underline. The rest are replaced below.
  StarterKit.configure({
    underline: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    document: false,
    link: false,
    listItem: false,
    orderedList: false,
    paragraph: false,
  }),
  NoteDocument,
  NoteParagraph,
  NoteCodeBlock,
  NoteListItem,
  NoteBulletList,
  NoteOrderedList,
  // Inside any other mark, and combined with it: **`code`**.
  Code.extend({ excludes: "", priority: 50 }),
  NoteLink.configure({ openOnClick: false }),
  NoteTaskList,
  NoteTaskItem.configure({ nested: true }),
  // A cell of a Markdown table is one line.
  NoteTable,
  TableRow,
  TableHeader.extend({ content: "paragraph" }),
  TableCell.extend({ content: "paragraph" }),
  Literal,
  Picture,
];

/** The entity references Tiptap would decode, so text that looks like one is kept as typed. */
const ENTITY_LIKE = /&(?=(?:lt|gt|quot|amp|#\d+|#x[\da-f]+);)/gi;
const HTML_LIKE = /(<!--[\s\S]*?-->|<\/?[A-Za-z][^<>]*>)/;
/** Inline syntax. An underscore inside a word, as in snake_case, is none. */
const SYNTAX = /[\\`*[\]~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;

/** Text as Markdown. Angle brackets stay as they are, and nothing inside a tag is escaped. */
const escapeText = (text: string) =>
  text
    .split(HTML_LIKE)
    .map((part, index) => (index % 2 ? part : part.replace(ENTITY_LIKE, "&amp;").replace(SYNTAX, "\\$&")))
    .join("");

/** The parts of Tiptap's manager that are replaced; it offers no options for them. */
interface Internals {
  codeTypes: Set<string>;
  encodeTextForMarkdown(text: string, node: JSONContent, parent?: JSONContent): string;
  parseToken(token: MarkdownToken, implicit?: boolean): JSONContent | JSONContent[] | null;
  parseInlineTokens(tokens: MarkdownToken[]): JSONContent[];
  tokenizeInline(source: string): MarkdownToken[];
}

let manager: MarkdownManager | undefined;

function markdownManager(): MarkdownManager {
  if (manager) return manager;
  manager = new MarkdownManager({ extensions: noteExtensions });
  const internals = manager as unknown as Internals;

  internals.encodeTextForMarkdown = (text, node, parent) => {
    const code =
      internals.codeTypes.has(parent?.type ?? "") || node.marks?.some((mark) => internals.codeTypes.has(mark.type));
    return code ? text : escapeText(text);
  };

  // Raw HTML is text, never parsed into the elements it names.
  const parseToken = internals.parseToken.bind(manager);
  internals.parseToken = (token, implicit) => {
    // A list item's text after a nested list arrives bare, its Markdown not yet read.
    if (token.type === "text") {
      const inline = token.tokens?.length ? token.tokens : internals.tokenizeInline(token.text ?? "");
      return { type: "paragraph", content: internals.parseInlineTokens(inline) };
    }
    // An empty quote still has a line, for the cursor to be in.
    if (token.type === "blockquote" && !token.tokens?.length) return { type: "blockquote", content: [{ type: "paragraph" }] };
    if (token.type !== "def" && !(token.type === "html" && token.block)) return parseToken(token, implicit);
    const text = token.raw!.replace(/\n+$/, "");
    return { type: "literal", content: [{ type: "text", text }] };
  };
  const parseInlineTokens = internals.parseInlineTokens.bind(manager);
  internals.parseInlineTokens = (tokens) =>
    parseInlineTokens(
      tokens.map((token) =>
        // Escaped, so that decoding gives back exactly what was typed. A box that isn't
        // ticked here is text too.
        token.type === "html" || token.type === "checkbox"
          ? { type: "text", raw: token.raw, text: token.raw!.replaceAll("&", "&amp;") }
          : token,
      ),
    );
  return manager;
}

/** A Note's Markdown as the editor's content. */
export function readMarkdown(source: string): JSONContent {
  const content = markdownManager().parse(source.replace(/\r\n?/g, "\n"));
  return content.content?.length ? content : { type: "doc", content: [{ type: "paragraph" }] };
}

/** A line break can't be written in a heading or a table cell, so there it is a space. */
function onOneLine(node: JSONContent, inside = false): JSONContent {
  if (inside && node.type === "hardBreak") return { type: "text", text: " " };
  // As can't the newline of a heading underlined over two lines.
  if (inside && node.text?.includes("\n")) return { ...node, text: node.text.replaceAll("\n", " ") };
  const oneLine = inside || node.type === "heading" || node.type === "tableCell" || node.type === "tableHeader";
  return node.content ? { ...node, content: node.content.map((child) => onOneLine(child, oneLine)) } : node;
}

/** The editor's content as a Note's Markdown. */
export const writeMarkdown = (content: JSONContent): string =>
  markdownManager()
    .serialize(onOneLine(content))
    .replace(/^\n+/, "")
    // Empty paragraphs at the end say nothing.
    .replace(/(?:\n|&nbsp;)+$/, "");
