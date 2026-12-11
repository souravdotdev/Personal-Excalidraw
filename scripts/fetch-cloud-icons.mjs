// Downloads the official cloud icon archives and converts them to
// dist/icons/<prefix>.json (IconifyJSON), next to the bundled sets.
//
// Their terms don't allow us to redistribute them, so they are fetched while the
// image is built and are never committed. A set that can't be fetched is left
// out with a warning; the build carries on.
//
// To update a set, take the new link from its page and replace `url` and
// `sha256` (`shasum -a 256 <the zip>`).
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { convertParsedSVG, parseSVGContent } from "@iconify/utils";
import { unzipSync } from "fflate";

const SETS = [
  {
    prefix: "aws",
    label: "AWS",
    // From https://aws.amazon.com/architecture/icons/
    url: "https://d1.awsstatic.com/onedam/marketing-channels/website/public/shared/architecture-icon-release/Icon-package_07312026.5846e92413caa21490223536cc97f1269e44fa92.zip",
    sha256: "d2d166c453526471749d520e0db022c459abef759d2946cf2dd1d1c992dc6526",
    // Which files in the archive are icons, and what each is called. When two
    // get the same name, the earlier pattern wins. Sizes other than the largest
    // and variants for dark backgrounds are left out.
    files: [
      [/^Architecture-Service-Icons[^/]*\/[^/]+\/64\/Arch_(.+)_64\.svg$/, (name) => name],
      [/^Category-Icons[^/]*\/[^/]+_64\/Arch-Category_(.+)_64\.svg$/, (name) => `${name} category`],
      [/^Architecture-Group-Icons[^/]*\/(.+)_32\.svg$/, (name) => name],
      [/^Resource-Icons[^/]*\/(?:[^/]+\/)+Res_(.+)_48(?:_Light)?\.svg$/, (name) => name],
    ],
  },
  {
    prefix: "azure",
    label: "Azure",
    // From https://learn.microsoft.com/en-us/azure/architecture/icons/
    url: "https://arch-center.azureedge.net/icons/Azure_Public_Service_Icons_V25.zip",
    sha256: "f293d99252b3638557dd08ccbff9f2529083473d39b373fb2af29a7200351339",
    // File names start with a number, and one icon can be in several folders.
    files: [[/\/\d+\s*-icon-service-([^/]+)\.svg$/, (name) => name]],
  },
];

const out = new URL("../dist/icons/", import.meta.url);

const kebab = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function download(url, sha256) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const archive = new Uint8Array(await response.arrayBuffer());
  const actual = createHash("sha256").update(archive).digest("hex");
  if (actual !== sha256) throw new Error(`checksum mismatch: expected ${sha256}, got ${actual}`);
  return archive;
}

function iconsIn(archive, files) {
  // Unpacked in memory, so nothing in the archive chooses where it is written.
  const entries = Object.entries(unzipSync(archive, { filter: ({ name }) => files.some(([p]) => p.test(name)) }));
  entries.sort(([a], [b]) => a.localeCompare(b));
  const icons = {};
  for (const [pattern, nameOf] of files) {
    for (const [path, bytes] of entries) {
      const match = path.match(pattern);
      if (!match) continue;
      const name = kebab(nameOf(match[1]));
      if (icons[name]) continue;
      const parsed = parseSVGContent(new TextDecoder().decode(bytes));
      const icon = parsed && convertParsedSVG(parsed);
      if (icon) icons[name] = icon;
    }
  }
  return icons;
}

await mkdir(out, { recursive: true });
for (const set of SETS) {
  try {
    const url = process.env[`${set.prefix.toUpperCase()}_ICONS_URL`] || set.url;
    const icons = iconsIn(await download(url, set.sha256), set.files);
    const count = Object.keys(icons).length;
    if (count === 0) throw new Error("no icons found in the archive");
    await writeFile(new URL(`${set.prefix}.json`, out), JSON.stringify({ prefix: set.prefix, icons }));
    console.log(`${set.label}: ${count} icons`);
  } catch (error) {
    const reason = error.cause ? `${error.message} (${error.cause.message})` : error.message;
    console.warn(`WARNING: the ${set.label} icons were left out: ${reason}`);
  }
}
