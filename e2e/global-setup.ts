import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { docker, RUN_LABEL } from "./docker";

const root = fileURLToPath(new URL("..", import.meta.url));

function build(tag: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["build", "--provenance=false", "-t", tag, root], {
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`docker build failed (${code})`)),
    );
  });
}

/**
 * Each run gets its own image tag and container label, so runs in different
 * worktrees don't collide. Set E2E_IMAGE to test an image you built yourself.
 */
export default async function globalSetup() {
  const runId = randomBytes(4).toString("hex");
  const ownImage = !process.env.E2E_IMAGE;
  const image = process.env.E2E_IMAGE ?? `personal-excalidraw-e2e:${runId}`;
  process.env.E2E_RUN_ID = runId;
  process.env.E2E_IMAGE = image;

  if (ownImage) await build(image);

  return async function globalTeardown() {
    const strays = await docker("ps", "-aq", "--filter", `label=${RUN_LABEL}=${runId}`);
    if (strays) await docker("rm", "-f", ...strays.split("\n"));
    const volumes = await docker("volume", "ls", "-q", "--filter", `label=${RUN_LABEL}=${runId}`);
    if (volumes) await docker("volume", "rm", "-f", ...volumes.split("\n"));
    if (ownImage) await docker("image", "rm", "-f", image);
  };
}
