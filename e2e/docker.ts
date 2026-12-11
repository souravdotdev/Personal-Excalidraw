import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export async function docker(...args: string[]): Promise<string> {
  const { stdout } = await run("docker", args, { maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

/** Label on every container a test run starts, so teardown can find strays. */
export const RUN_LABEL = "personal-excalidraw.e2e-run";
