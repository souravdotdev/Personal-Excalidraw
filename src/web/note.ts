/**
 * Draws a Note: Markdown laid out by the app as a card of text and rectangles,
 * with the fonts it uses embedded as data, so it looks the same everywhere.
 * It is drawn here, in the page, where text can be measured with the fonts
 * loaded. Nothing in the Markdown becomes markup: raw HTML is drawn as the text
 * it is, and links and pictures as their words.
 */
import { Lexer, type Token, type Tokens } from "marked";
import { MAX_CHARACTERS, MAX_LINES, type NoteSource, type SnippetTheme } from "../shared/snippet";

type Face = "heading" | "regular" | "bold" | "italic" | "boldItalic" | "mono";

/** One script's part of a face: the characters it holds, as a CSS unicode-range, and the font, as base64 woff2. */
interface FontPart {
  range: string;
  woff2: string;
}

/** The fonts made by scripts/build-fonts.mjs. */
type NoteFonts = Record<Face, FontPart[]>;

/** Whether any of the code points falls in the unicode-range. */
function covers(range: string, used: Set<number>): boolean {
  return range.split(",").some((part) => {
    const [from, to = from] = part.slice(2).split("-").map((hex) => parseInt(hex, 16));
    for (const point of used) if (point >= from && point <= to) return true;
    return false;
  });
}

/** How each face is named and described, in the page and in the picture. */
const FACES: Record<Face, { family: string; weight: number; style: "normal" | "italic" }> = {
  heading: { family: "Note Excalifont", weight: 400, style: "normal" },
  regular: { family: "Note Nunito", weight: 400, style: "normal" },
  bold: { family: "Note Nunito", weight: 700, style: "normal" },
  italic: { family: "Note Nunito", weight: 400, style: "italic" },
  boldItalic: { family: "Note Nunito", weight: 700, style: "italic" },
  mono: { family: "Note Mono", weight: 400, style: "normal" },
};

const COLOURS: Record<SnippetTheme, Record<"card" | "border" | "text" | "muted" | "heading" | "code" | "rule" | "head" | "link", string>> = {
  light: {
    card: "#ffffff",
    border: "#d6d6de",
    text: "#1f2328",
    muted: "#59636e",
    heading: "#1b1b1f",
    code: "#eff1f3",
    rule: "#d1d9e0",
    head: "#f4f5f7",
    link: "#4a47b1",
  },
  dark: {
    card: "#232329",
    border: "#3a3a44",
    text: "#e3e3e8",
    muted: "#a1a1ad",
    heading: "#f4f4f6",
    code: "#33333d",
    rule: "#43434e",
    head: "#2c2c34",
    link: "#a8a5ff",
  },
};

const PADDING = 24;
/** The widest the text gets before it wraps: a comfortable reading width. */
const MAX_CONTENT = 440;
/** So that a one-word note is still a card. */
const MIN_CONTENT = 120;
const BODY = { size: 15, line: 23 };
const HEADINGS = [
  { size: 28, line: 36 },
  { size: 24, line: 32 },
  { size: 21, line: 28 },
  { size: 18, line: 25 },
];
const MONO_SCALE = 0.88;
const BLOCK_GAP = 10;
const LIST_INDENT = 22;
/** Between the items of a tight list. */
const ITEM_GAP = 3;
/** A little air above a heading that follows something. */
const HEADING_AIR = 4;
/** The corners of the tint behind inline code, and behind a block of it. */
const CODE_RADIUS = 4;
const CODE_BLOCK_RADIUS = 6;
const QUOTE_INDENT = 16;
const CELL_X = 10;
const CELL_Y = 6;

/** The card's look, as CSS variables for the editor that is meant to look like it. */
export function cardVariables(theme: SnippetTheme): Record<`--note-${string}`, string> {
  const colours = COLOURS[theme];
  const px = (size: number) => `${size}px`;
  return {
    ...Object.fromEntries(Object.entries(colours).map(([name, colour]) => [`--note-${name}`, colour])),
    ...Object.fromEntries(
      HEADINGS.flatMap(({ size, line }, index) => [
        [`--note-h${index + 1}-size`, px(size)],
        [`--note-h${index + 1}-line`, px(line)],
      ]),
    ),
    "--note-heading-font": `"${FACES.heading.family}", cursive`,
    "--note-body-font": `"${FACES.regular.family}", sans-serif`,
    "--note-mono-font": `"${FACES.mono.family}", monospace`,
    "--note-size": px(BODY.size),
    "--note-line": px(BODY.line),
    "--note-mono-size": px(Math.round(BODY.size * MONO_SCALE * 2) / 2),
    "--note-mono-scale": String(MONO_SCALE),
    "--note-width": px(MAX_CONTENT),
    "--note-padding": px(PADDING),
    "--note-gap": px(BLOCK_GAP),
    "--note-list-indent": px(LIST_INDENT),
    "--note-item-gap": px(ITEM_GAP),
    "--note-heading-air": px(HEADING_AIR),
    "--note-code-radius": px(CODE_RADIUS),
    "--note-code-block-radius": px(CODE_BLOCK_RADIUS),
    "--note-quote-indent": px(QUOTE_INDENT),
    "--note-cell-x": px(CELL_X),
    "--note-cell-y": px(CELL_Y),
  };
}

let fonts: Promise<NoteFonts> | undefined;

/** Fetches the fonts once, and loads them into the page for measuring and writing. */
export function loadFonts(): Promise<NoteFonts> {
  return (fonts ??= (async () => {
    const response = await fetch("/fonts/note/fonts.json");
    if (!response.ok) throw new Error("The note fonts couldn't be loaded.");
    const data = (await response.json()) as NoteFonts;
    await Promise.all(
      (Object.keys(FACES) as Face[]).flatMap((face) =>
        data[face].map(async ({ range, woff2 }) => {
          const { family, weight, style } = FACES[face];
          const bytes = Uint8Array.from(atob(woff2), (c) => c.charCodeAt(0));
          const loaded = await new FontFace(family, bytes, { weight: String(weight), style, unicodeRange: range }).load();
          document.fonts.add(loaded);
        }),
      ),
    );
    return data;
  })().catch((error) => {
    fonts = undefined;
    throw error;
  }));
}

interface Style {
  face: Face;
  size: number;
  colour: string;
  /** A tinted box behind the text, for inline code. */
  boxed?: boolean;
  strike?: boolean;
}

/** Text in one style, before it is wrapped. */
interface Run {
  text: string;
  style: Style;
}

/** A piece of a line, placed. */
interface Piece extends Run {
  x: number;
  width: number;
}

interface Line {
  pieces: Piece[];
  width: number;
}

let context: CanvasRenderingContext2D | undefined;

const cssFont = ({ face, size }: Style) => {
  const { family, weight, style } = FACES[face];
  return `${style} ${weight} ${size}px "${family}"`;
};

function measure(text: string, style: Style): number {
  context ??= document.createElement("canvas").getContext("2d")!;
  context.font = cssFont(style);
  return context.measureText(text).width;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The few character references people actually type. Anything else stays as written. */
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** The face for text that is bold and/or italic in a run of `base`. */
function emphasised(base: Style, change: { bold?: boolean; italic?: boolean }): Style {
  // Headings have one face: the hand-drawn one.
  if (base.face === "heading" || base.face === "mono") return base;
  const bold = change.bold || base.face === "bold" || base.face === "boldItalic";
  const italic = change.italic || base.face === "italic" || base.face === "boldItalic";
  return { ...base, face: bold ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "regular" };
}

/** Flattens inline Markdown into runs of styled text. A line break is a run of "\n". */
function runsOf(tokens: Token[] | undefined, style: Style, colours: Record<string, string>): Run[] {
  const runs: Run[] = [];
  for (const token of tokens ?? []) {
    switch (token.type) {
      case "strong":
        runs.push(...runsOf(token.tokens, emphasised(style, { bold: true }), colours));
        break;
      case "em":
        runs.push(...runsOf(token.tokens, emphasised(style, { italic: true }), colours));
        break;
      case "del":
        runs.push(...runsOf(token.tokens, { ...style, strike: true }, colours));
        break;
      case "link":
        runs.push(...runsOf(token.tokens, { ...style, colour: colours.link }, colours));
        break;
      case "codespan":
        runs.push({
          text: decode(token.text),
          style: { face: "mono", size: Math.round(style.size * MONO_SCALE * 2) / 2, colour: style.colour, boxed: true },
        });
        break;
      case "br":
        runs.push({ text: "\n", style });
        break;
      case "text":
        if ("tokens" in token && token.tokens?.length) runs.push(...runsOf(token.tokens, style, colours));
        else runs.push({ text: decode(token.text).replace(/\s+/g, " "), style });
        break;
      case "escape":
        runs.push({ text: token.text, style });
        break;
      case "image":
        runs.push({ text: token.text || "picture", style: { ...style, colour: colours.muted } });
        break;
      // Raw HTML, and anything this app doesn't draw: the text exactly as typed.
      default:
        runs.push({ text: ("text" in token ? token.text : token.raw).replace(/\s+/g, " "), style });
    }
  }
  return runs;
}

/** Breaks a word that is wider than a whole line into pieces that fit. */
function breakWord(word: string, style: Style, width: number): string[] {
  const parts: string[] = [];
  let part = "";
  for (const character of word) {
    if (part && measure(part + character, style) > width) {
      parts.push(part);
      part = "";
    }
    part += character;
  }
  return part ? [...parts, part] : parts;
}

/** Wraps runs into lines no wider than `width`. */
function wrap(runs: Run[], width: number): Line[] {
  /** Words and spaces, each in its style. */
  const atoms: Run[] = runs.flatMap((run) =>
    run.text === "\n" ? [run] : run.text.split(/( +)/).filter(Boolean).map((text) => ({ text, style: run.style })),
  );
  // Neighbouring atoms with no space between them are one word, which never breaks across lines.
  const units: { space: boolean; atoms: Run[] }[] = [];
  for (const atom of atoms) {
    const space = atom.text === "\n" || atom.text.trim() === "";
    const last = units.at(-1);
    if (last && !space && !last.space) last.atoms.push(atom);
    else units.push({ space, atoms: [atom] });
  }

  const lines: Run[][] = [[]];
  let used = 0;
  /** Spaces waiting for a word to follow them on the same line. */
  let spaces: Run[] = [];
  const newLine = () => {
    lines.push([]);
    used = 0;
    spaces = [];
  };
  const unitWidth = (unit: Run[]) => unit.reduce((sum, atom) => sum + measure(atom.text, atom.style), 0);
  for (const unit of units) {
    if (unit.atoms[0].text === "\n") {
      newLine();
      continue;
    }
    if (unit.space) {
      if (used > 0) spaces.push(...unit.atoms);
      continue;
    }
    const wordWidth = unitWidth(unit.atoms);
    const gap = unitWidth(spaces);
    if (used > 0 && used + gap + wordWidth > width) newLine();
    else {
      lines.at(-1)!.push(...spaces);
      used += gap;
      spaces = [];
    }
    if (wordWidth <= width) {
      lines.at(-1)!.push(...unit.atoms);
      used += wordWidth;
      continue;
    }
    // Wider than a whole line: broken wherever it has to be.
    for (const atom of unit.atoms) {
      for (const text of breakWord(atom.text, atom.style, width)) {
        const partWidth = measure(text, atom.style);
        if (used > 0 && used + partWidth > width) newLine();
        lines.at(-1)!.push({ text, style: atom.style });
        used += partWidth;
      }
    }
  }

  return lines.map((atomsOfLine) => {
    // Trailing spaces take no room.
    while (atomsOfLine.length && atomsOfLine.at(-1)!.text.trim() === "") atomsOfLine.pop();
    // Neighbours in the same style become one piece, measured whole so that kerning matches the picture.
    const merged: Run[] = [];
    for (const atom of atomsOfLine) {
      const last = merged.at(-1);
      if (last && last.style === atom.style) last.text += atom.text;
      else merged.push({ ...atom });
    }
    let x = 0;
    const pieces = merged.map((run) => {
      const pieceWidth = measure(run.text, run.style);
      const piece = { ...run, x, width: pieceWidth };
      x += pieceWidth;
      return piece;
    });
    return { pieces, width: x };
  });
}

/** What the picture is made of. */
type Shape =
  | { kind: "text"; x: number; y: number; pieces: Piece[]; lineHeight: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number; fill: string; radius?: number }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; colour: string };

class Layout {
  shapes: Shape[] = [];
  /** The rightmost point anything reached, for fitting the card to its text. */
  right = 0;
  faces = new Set<Face>();

  constructor(
    readonly colours: Record<string, string>,
    /** Where wrapping happens; Infinity while finding the natural width. */
    readonly width: number,
  ) {}

  /** Draws wrapped lines at (x, y), each `lineHeight` tall; returns the y below them. */
  lines(lines: Line[], x: number, y: number, lineHeight: number, align: "left" | "center" | "right" | null = "left", room = 0) {
    for (const line of lines) {
      const shift = align === "right" ? room - line.width : align === "center" ? (room - line.width) / 2 : 0;
      const left = x + Math.max(0, shift);
      if (line.pieces.length) this.shapes.push({ kind: "text", x: left, y, pieces: line.pieces, lineHeight });
      for (const piece of line.pieces) this.faces.add(piece.style.face);
      this.right = Math.max(this.right, left + line.width);
      y += lineHeight;
    }
    return y;
  }

  paragraph(runs: Run[], x: number, y: number, width: number, lineHeight: number) {
    return this.lines(wrap(runs, width), x, y, lineHeight);
  }

  /** Lays out block tokens from (x, y) in `width`; returns the y below them. */
  blocks(tokens: Token[], x: number, y: number, width: number, base: Style, tight = false): number {
    let first = true;
    for (const token of tokens) {
      if (token.type === "space") continue;
      if (!first) y += tight ? 2 : BLOCK_GAP;
      first = false;
      y = this.block(token, x, y, width, base, tight);
    }
    return y;
  }

  block(token: Token, x: number, y: number, width: number, base: Style, tight: boolean): number {
    const colours = this.colours;
    switch (token.type) {
      case "heading": {
        const { size, line } = HEADINGS[Math.min(token.depth, HEADINGS.length) - 1];
        const style: Style = { face: "heading", size, colour: colours.heading };
        return this.paragraph(runsOf(token.tokens, style, colours), x, y + (y > 0 ? HEADING_AIR : 0), width, line);
      }
      case "paragraph":
      case "text":
        return this.paragraph(
          "tokens" in token && token.tokens ? runsOf(token.tokens, base, colours) : [{ text: token.text, style: base }],
          x,
          y,
          width,
          BODY.line,
        );
      case "list":
        return this.list(token as Tokens.List, x, y, width, base);
      case "blockquote": {
        const top = y;
        const bottom = this.blocks(token.tokens ?? [], x + QUOTE_INDENT, y, width - QUOTE_INDENT, {
          ...base,
          colour: colours.muted,
        });
        this.shapes.push({ kind: "rect", x, y: top + 2, width: 3, height: bottom - top - 4, fill: colours.rule, radius: 1.5 });
        return bottom;
      }
      case "code":
        return this.codeBlock(token.text, x, y, width, base);
      case "table":
        return this.table(token as Tokens.Table, x, y, width, base);
      case "hr":
        if (Number.isFinite(width)) this.shapes.push({ kind: "line", x1: x, y1: y + 8, x2: x + width, y2: y + 8, colour: colours.rule });
        return y + 16;
      // Raw HTML, and anything else: the text exactly as typed, line by line.
      default: {
        const text = (("text" in token && typeof token.text === "string" ? token.text : token.raw) as string).replace(/\n+$/, "");
        const runs = text.split("\n").flatMap((line, index) => [
          ...(index > 0 ? [{ text: "\n", style: base }] : []),
          { text: line, style: base },
        ]);
        return this.paragraph(runs, x, y, width, BODY.line);
      }
    }
  }

  list(list: Tokens.List, x: number, y: number, width: number, base: Style, depth = 0) {
    const start = typeof list.start === "number" ? list.start : 1;
    list.items.forEach((item, index) => {
      if (index > 0) y += list.loose ? BLOCK_GAP : ITEM_GAP;
      const marker = list.ordered ? `${start + index}.` : depth === 0 ? "•" : "–";
      const prefix = item.task ? (item.checked ? "[x] " : "[ ] ") : "";
      const markerStyle: Style = { ...base, colour: list.ordered ? base.colour : this.colours.muted };
      this.lines(wrap([{ text: marker, style: markerStyle }], Infinity), x, y, BODY.line);
      let first = true;
      const indent = Math.max(LIST_INDENT, list.ordered ? measure(`${start + list.items.length - 1}.`, base) + 8 : 0);
      for (const token of item.tokens) {
        if (token.type === "space") continue;
        if (!first) y += list.loose ? BLOCK_GAP : ITEM_GAP;
        if (token.type === "list") {
          y = this.list(token as Tokens.List, x + indent, y, width - indent, base, depth + 1);
        } else if (first && prefix) {
          const runs = [{ text: prefix, style: { ...base, face: "mono" as Face, size: base.size * MONO_SCALE } }, ...runsOf("tokens" in token ? token.tokens : [], base, this.colours)];
          y = this.paragraph(runs, x + indent, y, width - indent, BODY.line);
        } else {
          y = this.block(token, x + indent, y, width - indent, base, !list.loose);
        }
        first = false;
      }
      if (first) y += BODY.line;
    });
    return y;
  }

  codeBlock(source: string, x: number, y: number, width: number, base: Style) {
    const style: Style = { face: "mono", size: Math.round(base.size * MONO_SCALE * 2) / 2, colour: base.colour };
    const lineHeight = Math.round(style.size * 1.5);
    const inner = width - CELL_X * 2;
    const lines = source.split("\n").flatMap((line) => {
      const text = line.replace(/\t/g, "    ");
      if (!text) return [{ pieces: [], width: 0 }];
      const parts = Number.isFinite(inner) ? breakWord(text, style, inner) : [text];
      return parts.map((part) => {
        const partWidth = measure(part, style);
        return { pieces: [{ text: part, style, x: 0, width: partWidth }], width: partWidth };
      });
    });
    const height = lines.length * lineHeight + CELL_Y * 2;
    const index = this.shapes.length;
    const bottom = this.lines(lines, x + CELL_X, y + CELL_Y, lineHeight) + CELL_Y;
    const boxWidth = Number.isFinite(width) ? width : this.right - x + CELL_X;
    this.shapes.splice(index, 0, { kind: "rect", x, y, width: boxWidth, height, fill: this.colours.code, radius: CODE_BLOCK_RADIUS });
    this.right = Math.max(this.right, x + boxWidth);
    return bottom;
  }

  table(table: Tokens.Table, x: number, y: number, width: number, base: Style) {
    const headStyle = emphasised(base, { bold: true });
    const rows = [
      table.header.map((cell) => runsOf(cell.tokens, headStyle, this.colours)),
      ...table.rows.map((row) => row.map((cell) => runsOf(cell.tokens, base, this.colours))),
    ];
    const columns = table.header.length;
    const natural = Array.from({ length: columns }, (_, column) =>
      Math.max(24, ...rows.map((row) => Math.max(0, ...wrap(row[column] ?? [], Infinity).map((line) => line.width)))),
    );
    const widths = fit(natural.map((w) => w + CELL_X * 2), width);

    const top = y;
    const headerAt = this.shapes.length;
    const rowTops: number[] = [];
    rows.forEach((row, rowIndex) => {
      rowTops.push(y);
      let bottom = y;
      let left = x;
      row.forEach((runs, column) => {
        const room = widths[column] - CELL_X * 2;
        const lines = wrap(runs, room);
        bottom = Math.max(bottom, this.lines(lines, left + CELL_X, y + CELL_Y, BODY.line, table.align[column], room) + CELL_Y);
        left += widths[column];
      });
      if (rowIndex === 0) {
        // Behind the header's text.
        this.shapes.splice(headerAt, 0, {
          kind: "rect",
          x,
          y,
          width: widths.reduce((a, b) => a + b, 0),
          height: bottom - y,
          fill: this.colours.head,
        });
      }
      y = bottom;
    });
    const total = widths.reduce((a, b) => a + b, 0);
    const rule = this.colours.rule;
    for (const rowTop of [...rowTops, y]) this.shapes.push({ kind: "line", x1: x, y1: rowTop, x2: x + total, y2: rowTop, colour: rule });
    let left = x;
    for (const columnWidth of [0, ...widths]) {
      left += columnWidth;
      this.shapes.push({ kind: "line", x1: left, y1: top, x2: left, y2: y, colour: rule });
    }
    this.right = Math.max(this.right, x + total);
    return y;
  }
}

/** Column widths that fit in `room`: narrow columns keep their width, wide ones share what is left. */
function fit(natural: number[], room: number): number[] {
  const total = natural.reduce((a, b) => a + b, 0);
  if (total <= room) return natural;
  const widths = [...natural];
  let open = natural.map((_, index) => index);
  let left = room;
  for (;;) {
    const share = left / open.length;
    const narrow = open.filter((index) => natural[index] <= share);
    if (!narrow.length) break;
    for (const index of narrow) left -= natural[index];
    open = open.filter((index) => natural[index] > share);
    if (!open.length) return widths;
  }
  const wide = open.reduce((sum, index) => sum + natural[index], 0);
  for (const index of open) widths[index] = Math.max(CELL_X * 2 + 24, (natural[index] / wide) * left);
  return widths;
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const CLASSES: Record<Face, string> = { heading: "h", regular: "r", bold: "b", italic: "i", boldItalic: "bi", mono: "m" };

/** Checks a note the way the user would put it right. */
function check(source: string) {
  if (source.length > MAX_CHARACTERS) {
    throw new Error(`That's too long for a note: at most ${MAX_CHARACTERS.toLocaleString("en")} characters`);
  }
  if (source.split("\n").length > MAX_LINES) throw new Error(`That's too long for a note: at most ${MAX_LINES} lines`);
}

/** The note's picture, as SVG source. */
export async function renderNote({ source, theme }: NoteSource): Promise<string> {
  check(source);
  const data = await loadFonts();
  const colours = COLOURS[theme];
  // Characters XML can't hold would make the picture unloadable, so they're drawn as spaces.
  const drawable = source.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, " ");
  const tokens = Lexer.lex(drawable, { gfm: true });
  const base: Style = { face: "regular", size: BODY.size, colour: colours.text };

  // Once without wrapping to find how wide the text wants to be, then for real.
  const natural = new Layout(colours, Infinity);
  natural.blocks(tokens, 0, 0, Infinity, base);
  const content = Math.ceil(Math.min(MAX_CONTENT, Math.max(MIN_CONTENT, natural.right)));
  const layout = new Layout(colours, content);
  const bottom = layout.blocks(tokens, 0, 0, content, base);

  const width = content + PADDING * 2;
  const height = Math.max(Math.ceil(bottom), BODY.line) + PADDING * 2;
  const at = (n: number) => +(n + PADDING).toFixed(2);

  const drawn = layout.shapes.map((shape) => {
    if (shape.kind === "rect") {
      return `<rect x="${at(shape.x)}" y="${at(shape.y)}" width="${+shape.width.toFixed(2)}" height="${+shape.height.toFixed(2)}"${shape.radius ? ` rx="${shape.radius}"` : ""} fill="${shape.fill}"/>`;
    }
    if (shape.kind === "line") {
      // On the half pixel, so that a one-pixel rule is crisp.
      const half = (n: number) => Math.round(at(n)) + 0.5;
      return `<path d="M${half(shape.x1)} ${half(shape.y1)}L${half(shape.x2)} ${half(shape.y2)}" stroke="${shape.colour}"/>`;
    }
    const extras: string[] = [];
    const spans = shape.pieces.map((piece) => {
      const { style } = piece;
      const x = at(shape.x + piece.x);
      // The text sits in the middle of its line.
      const baseline = at(shape.y + shape.lineHeight / 2 + style.size * 0.35);
      if (style.boxed) {
        extras.push(
          `<rect x="${+(x - 3).toFixed(2)}" y="${+(baseline - style.size * 0.95).toFixed(2)}" width="${+(piece.width + 6).toFixed(2)}" height="${+(style.size * 1.3).toFixed(2)}" rx="${CODE_RADIUS}" fill="${colours.code}"/>`,
        );
      }
      if (style.strike) {
        const y = +(baseline - style.size * 0.3).toFixed(2);
        extras.push(`<path d="M${x} ${y}h${+piece.width.toFixed(2)}" stroke="${style.colour}"/>`);
      }
      return `<tspan x="${x}" y="${baseline}" class="${CLASSES[style.face]}" font-size="${style.size}" fill="${style.colour}">${escape(piece.text)}</tspan>`;
    });
    return `${extras.join("")}<text>${spans.join("")}</text>`;
  });

  // Only the parts of each face that hold characters of this note.
  const used = new Set([...drawable].map((character) => character.codePointAt(0)!));
  const faceRules = (Object.keys(FACES) as Face[])
    .filter((face) => layout.faces.has(face))
    .flatMap((face) => {
      const { family, weight, style } = FACES[face];
      return data[face]
        .filter(({ range }) => covers(range, used))
        .map(
          ({ range, woff2 }) =>
            `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${woff2}) format("woff2");font-weight:${weight};font-style:${style};unicode-range:${range}}`,
        );
    });
  const classRules = (Object.keys(FACES) as Face[]).map((face) => {
    const { family, weight, style } = FACES[face];
    const fallback = face === "mono" ? "monospace" : face === "heading" ? "cursive" : "sans-serif";
    return `.${CLASSES[face]}{font-family:"${family}",${fallback};font-weight:${weight};font-style:${style}}`;
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    "<style>",
    ...faceRules,
    `text{white-space:pre;font-kerning:normal;font-variant-ligatures:none}`,
    ...classRules,
    "</style>",
    `<rect width="${width}" height="${height}" rx="12" fill="${colours.card}"/>`,
    `<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="11.5" fill="none" stroke="${colours.border}"/>`,
    `<g xml:space="preserve">${drawn.join("")}</g>`,
    "</svg>",
  ].join("");
}
