import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { COMMON_ICONS } from "../src/server/common-icons";
import { docker, RUN_LABEL } from "./docker";
import { isOptional } from "./icons";

const root = fileURLToPath(new URL("..", import.meta.url));

test("when the cloud icons can't be downloaded, the app still builds and runs without them", async () => {
  test.setTimeout(300_000);
  const runId = process.env.E2E_RUN_ID!;
  const unique = randomBytes(4).toString("hex");
  const name = `excalidraw-e2e-${runId}-${unique}`;
  try {
    // One address that doesn't resolve, and one that serves something other than
    // the pinned archive. Unique, so the download step is never taken from cache.
    const { stderr } = await promisify(execFile)(
      "docker",
      [
        "build", "--provenance=false", "--progress=plain",
        "--build-arg", `AWS_ICONS_URL=https://icons.invalid/${unique}.zip`,
        "--build-arg", `AZURE_ICONS_URL=data:,not-the-archive-${unique}`,
        "-t", name, root,
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    );
    expect(stderr).toMatch(/WARNING: the AWS icons were left out: fetch failed/);
    expect(stderr).toMatch(/WARNING: the Azure icons were left out: checksum mismatch/);

    await docker("run", "-d", "--name", name, "--label", `${RUN_LABEL}=${runId}`, "--network", "none", name);
    // With no network there is no port to publish, so ask from inside.
    const get = async (path: string) =>
      JSON.parse(
        await docker("exec", name, "node", "-e", `fetch("http://127.0.0.1:3777${path}").then(async (r) => { if (!r.ok) process.exit(1); console.log(await r.text()); })`),
      );
    await expect.poll(() => get("/api/health").catch(() => null), { timeout: 20_000 }).toEqual({ status: "ok" });

    expect((await get("/api/icons/categories")).map((c: { id: string }) => c.id)).toEqual(["tech", "symbols", "gcp", "system-design", "wireframe"]);
    expect((await get("/api/icons/search?q=kubernetes")).icons.map((i: { id: string }) => i.id)).toContain("logos:kubernetes");

    // The common icons from the missing sets are skipped, leaving no gaps.
    const common = COMMON_ICONS.filter((id) => !isOptional(id));
    expect(common.length).toBeLessThan(COMMON_ICONS.length);
    const opening: { id: string }[] = (await get("/api/icons/search?limit=200")).icons;
    expect(opening.map((icon) => icon.id).slice(0, common.length)).toEqual(common);
  } finally {
    await docker("rm", "-f", name).catch(() => {});
    await docker("image", "rm", "-f", name).catch(() => {});
  }
});
