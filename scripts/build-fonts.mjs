// Subsets the fonts that snippets are drawn in, once, at build time: the
// browser can't subset (see src/web/no-subset.js) and the server shouldn't need
// to. Writes dist/fonts/snippet-mono.json, which the server embeds in every
// code snippet's picture, and dist/web/fonts/note/fonts.json, which the page
// measures notes with and embeds in their pictures; each with its licences.
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";

/** Printable ASCII and Latin-1: what code is almost always written in. */
const CHARACTERS = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  // Quotes, dashes, the ellipsis and the bullet.
  [0x2013, 0x2014],
  [0x2018, 0x201d],
  [0x2022, 0x2022],
  [0x2026, 0x2026],
]
  .flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)))
  .join("");

const source = fileURLToPath(
  import.meta.resolve("@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2"),
);
const original = await readFile(source);
const woff2 = await subsetFont(original, CHARACTERS, { targetFormat: "woff2" });
const sfnt = await subsetFont(original, CHARACTERS, { targetFormat: "sfnt" });

/** The width of every character, as a fraction of the font size. */
function advanceOf(font) {
  const tables = new Map();
  const count = font.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    tables.set(font.toString("latin1", at, at + 4), font.readUInt32BE(at + 8));
  }
  const unitsPerEm = font.readUInt16BE(tables.get("head") + 18);
  const metrics = font.readUInt16BE(tables.get("hhea") + 34);
  const widths = new Map();
  for (let i = 0; i < metrics; i++) {
    const width = font.readUInt16BE(tables.get("hmtx") + i * 4);
    if (width) widths.set(width, (widths.get(width) ?? 0) + 1);
  }
  // A monospace font: one width for (almost) everything.
  const [width] = [...widths].sort((a, b) => b[1] - a[1])[0];
  return width / unitsPerEm;
}

const out = new URL("../dist/fonts/", import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(
  new URL("snippet-mono.json", out),
  JSON.stringify({ family: "JetBrains Mono", advance: advanceOf(sfnt), woff2: woff2.toString("base64") }),
);
await copyFile(new URL("../assets/fonts/JetBrainsMono-OFL.txt", import.meta.url), new URL("JetBrainsMono-OFL.txt", out));
console.log(`Snippet font: ${original.length} → ${woff2.length} bytes, advance ${advanceOf(sfnt)} em`);

// Notes: Excalifont for headings (OFL-1.1, no Reserved Font Name, so it may be
// subset), Nunito for the text (OFL-1.1), and the code font for inline code.
const subset = async (font) => (await subsetFont(font, CHARACTERS, { targetFormat: "woff2" })).toString("base64");

/** The editor splits Excalifont by script; the Latin part is the one that keeps the most of these characters. */
async function excalifont() {
  const dir = fileURLToPath(new URL("../node_modules/@excalidraw/excalidraw/dist/prod/fonts/Excalifont/", import.meta.url));
  const chunks = await Promise.all(
    (await readdir(dir)).filter((name) => name.endsWith(".woff2")).map(async (name) => subset(await readFile(dir + name))),
  );
  return chunks.sort((a, b) => b.length - a.length)[0];
}

const nunito = async (face) =>
  subset(await readFile(fileURLToPath(import.meta.resolve(`@fontsource/nunito/files/nunito-latin-${face}.woff2`))));

const noteFonts = {
  heading: await excalifont(),
  regular: await nunito("400-normal"),
  bold: await nunito("700-normal"),
  italic: await nunito("400-italic"),
  boldItalic: await nunito("700-italic"),
  mono: woff2.toString("base64"),
};
const noteOut = new URL("../dist/web/fonts/note/", import.meta.url);
await mkdir(noteOut, { recursive: true });
await writeFile(new URL("fonts.json", noteOut), JSON.stringify(noteFonts));
for (const licence of ["Excalifont-OFL.txt", "Nunito-OFL.txt", "JetBrainsMono-OFL.txt"]) {
  await copyFile(new URL(`../assets/fonts/${licence}`, import.meta.url), new URL(licence, noteOut));
}
console.log(
  `Note fonts: ${Object.entries(noteFonts)
    .map(([name, data]) => `${name} ${Math.round((data.length * 3) / 4 / 1024)} KB`)
    .join(", ")}`,
);
