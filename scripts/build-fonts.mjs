// Subsets the fonts that snippets are drawn in, once, at build time: the
// browser can't subset (see src/web/no-subset.js) and the server shouldn't need
// to. Writes dist/fonts/snippet-mono.json, which the server embeds in every
// code snippet's picture, and dist/web/fonts/note/fonts.json, which the page
// measures notes with and embeds in their pictures; each with its licences.
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";

/**
 * The characters each of Fontsource's per-script files holds, as a CSS
 * unicode-range. Fontsource cuts the fonts into these, and nothing outside
 * them (arrows, box drawing, most maths, CJK, emoji) is in any of its files.
 */
const RANGES = {
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext":
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  cyrillic: "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116",
  greek: "U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF",
};

/** Every character in a unicode-range, as a string. */
const charactersIn = (range) =>
  range
    .split(",")
    .map((part) => part.slice(2).split("-").map((hex) => parseInt(hex, 16)))
    .flatMap(([from, to = from]) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)))
    .filter((character) => character >= " ")
    .join("");

/** The Latin file's printable characters: what code is almost always written in. */
const CHARACTERS = charactersIn(RANGES.latin);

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
// Each face is a list of parts by script; a note's picture embeds only the
// parts its text needs.
const subset = async (font) => (await subsetFont(font, CHARACTERS, { targetFormat: "woff2" })).toString("base64");

/** The editor splits Excalifont by script; the Latin part is the one that keeps the most of these characters. */
async function excalifont() {
  const dir = fileURLToPath(new URL("../node_modules/@excalidraw/excalidraw/dist/prod/fonts/Excalifont/", import.meta.url));
  const chunks = await Promise.all(
    (await readdir(dir)).filter((name) => name.endsWith(".woff2")).map(async (name) => subset(await readFile(dir + name))),
  );
  return [{ range: RANGES.latin, woff2: chunks.sort((a, b) => b.length - a.length)[0] }];
}

/** A Fontsource font's files for these scripts, as they are: Fontsource already cut them to their range. */
const parts = (pkg, family, face, scripts) =>
  Promise.all(
    scripts.map(async (script) => ({
      range: RANGES[script],
      woff2: (await readFile(fileURLToPath(import.meta.resolve(`@fontsource/${pkg}/files/${family}-${script}-${face}.woff2`)))).toString("base64"),
    })),
  );

const nunito = (face) => parts("nunito", "nunito", face, ["latin", "latin-ext", "cyrillic"]);

const noteFonts = {
  heading: await excalifont(),
  regular: await nunito("400-normal"),
  bold: await nunito("700-normal"),
  italic: await nunito("400-italic"),
  boldItalic: await nunito("700-italic"),
  mono: [
    { range: RANGES.latin, woff2: woff2.toString("base64") },
    ...(await parts("jetbrains-mono", "jetbrains-mono", "400-normal", ["latin-ext", "cyrillic", "greek"])),
  ],
};
const noteOut = new URL("../dist/web/fonts/note/", import.meta.url);
await mkdir(noteOut, { recursive: true });
await writeFile(new URL("fonts.json", noteOut), JSON.stringify(noteFonts));
for (const licence of ["Excalifont-OFL.txt", "Nunito-OFL.txt", "JetBrainsMono-OFL.txt"]) {
  await copyFile(new URL(`../assets/fonts/${licence}`, import.meta.url), new URL(licence, noteOut));
}
console.log(
  `Note fonts: ${Object.entries(noteFonts)
    .map(([name, list]) => `${name} ${list.map(({ woff2: data }) => Math.round((data.length * 3) / 4 / 1024)).join("+")} KB`)
    .join(", ")}`,
);
