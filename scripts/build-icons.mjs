// Collects the bundled icon sets into dist/icons/<prefix>.json (IconifyJSON),
// where the server reads them.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SETS = ["logos", "devicon", "simple-icons", "gcp"];

const out = new URL("../dist/icons/", import.meta.url);
await mkdir(out, { recursive: true });
const sourceOf = (prefix) => fileURLToPath(import.meta.resolve(`@iconify-json/${prefix}/icons.json`));
for (const prefix of SETS) await copyFile(sourceOf(prefix), new URL(`${prefix}.json`, out));

// Tabler is offered as plain outline symbols: its filled variants would double
// them, and its brand logos would be second copies of the logo sets'. Aliases go
// too, so that none of those can be asked for by another name.
const { aliases, icons, ...tabler } = JSON.parse(await readFile(sourceOf("tabler"), "utf8"));
const outline = Object.entries(icons).filter(([name]) => !/^brand-|(^|-)filled(-|$)/.test(name));
await writeFile(new URL("tabler.json", out), JSON.stringify({ ...tabler, icons: Object.fromEntries(outline) }));
