// Picks the system design and wireframe shapes named in
// assets/libraries/names.json out of the committed libraries and writes them to
// dist/icons/shapes.json, where the server reads them.
import { mkdir, readFile, writeFile } from "node:fs/promises";

const libraries = new URL("../assets/libraries/", import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(name, libraries), "utf8"));

const shapes = [];
for (const [category, picks] of Object.entries(await readJson("names.json"))) {
  for (const { name, library, item, omit = [], aliases = [] } of picks) {
    const data = await readJson(`${library}.excalidrawlib`);
    // Version 1 libraries list bare element arrays, version 2 wraps each one.
    const found = (data.libraryItems ?? data.library)[item];
    const elements = (found?.elements ?? found)?.filter((element, i) => !element.isDeleted && !omit.includes(i));
    if (!elements?.length) throw new Error(`No item ${item} in ${library}`);
    shapes.push({ id: `${category}:${name.replaceAll(" ", "-")}`, name, category, aliases, elements });
  }
}

const out = new URL("../dist/icons/", import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL("shapes.json", out), JSON.stringify(shapes));
