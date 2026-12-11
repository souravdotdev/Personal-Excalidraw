// Collects the bundled icon sets into dist/icons/<prefix>.json (IconifyJSON),
// where the server reads them.
import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SETS = ["logos", "devicon", "simple-icons", "gcp"];

const out = new URL("../dist/icons/", import.meta.url);
await mkdir(out, { recursive: true });
for (const prefix of SETS) {
  const source = fileURLToPath(import.meta.resolve(`@iconify-json/${prefix}/icons.json`));
  await copyFile(source, new URL(`${prefix}.json`, out));
}
