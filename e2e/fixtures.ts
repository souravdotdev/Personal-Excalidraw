import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test as base, expect } from "@playwright/test";
import { docker, RUN_LABEL } from "./docker";
import { startIconifyStub, type IconifyStub } from "./iconify-stub";
import { watchForLeaks } from "./leaks";

/** The drawing the app opens. */
export const DEFAULT_DRAWING = "Untitled.excalidraw";

export interface App {
  /** Base URL of this test's own container. Changes when `restart` gives it another port. */
  readonly url: string;
  /** The drawings folder the app starts with, inside `home`. */
  dir: string;
  /**
   * The user's "home folder" in this test: what the app can browse. Mounted into
   * the container at the same path.
   */
  home: string;
  /** Restarts the container, keeping its settings volume. */
  restart(): Promise<void>;
  /** Name of the container, for `docker exec`. */
  container: string;
  read(path?: string): Promise<string>;
  /** Parsed drawing file, or null while it doesn't exist. */
  drawing(path?: string): Promise<{ elements: any[]; files: Record<string, any>; appState: any } | null>;
  write(path: string, content: string): Promise<void>;
  /** Changes whenever the file is written, even with identical content. */
  fileStamp(path?: string): Promise<string>;
}

async function waitUntilHealthy(url: string, container: string) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`App did not become healthy:\n${await docker("logs", container)}`);
}

export const test = base.extend<{ app: App; iconify: IconifyStub; appEnv: Record<string, string> }>({
  /** Extra environment for the test's container. */
  appEnv: [{}, { option: true }],
  // Every browser test also checks that nothing leaves the machine.
  context: async ({ context }, use) => {
    const leaks = await watchForLeaks(context);
    await use(context);
    expect([...new Set(leaks)], "the browser reached outside localhost").toEqual([]);
  },
  /** The Iconify the test's container talks to. */
  iconify: async ({}, use) => {
    const stub = await startIconifyStub();
    await use(stub);
    await stub.stop();
  },
  app: async ({ iconify, appEnv }, use, testInfo) => {
    const runId = process.env.E2E_RUN_ID!;
    const home = await mkdtemp(join(tmpdir(), "excalidraw-e2e-"));
    const dir = join(home, "Drawings");
    await mkdir(dir);
    const container = `excalidraw-e2e-${runId}-${randomBytes(4).toString("hex")}`;
    const settings = `${container}-settings`;
    try {
      // Where the folder chosen in the app is remembered.
      await docker("volume", "create", "--label", `${RUN_LABEL}=${runId}`, settings);
      await docker(
        "run", "-d",
        "--name", container,
        "--label", `${RUN_LABEL}=${runId}`,
        // Docker picks a free host port.
        "-p", "127.0.0.1::3777",
        // The home folder at its own path, as the compose file does.
        "--mount", `type=bind,source=${home},target=${home}`,
        "--mount", `type=volume,source=${settings},target=/settings`,
        "-e", `BROWSE_ROOT=${home}`,
        "-e", `DRAWINGS_DIR=${dir}`,
        "-e", `ICONIFY_URL=${iconify.url}`,
        ...Object.entries(appEnv).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
        process.env.E2E_IMAGE!,
      );
      const addressOf = async () => `http://${(await docker("port", container, "3777/tcp")).split("\n")[0]}`;
      let url = await addressOf();
      await waitUntilHealthy(url, container);

      const read = (path = DEFAULT_DRAWING) => readFile(join(dir, path), "utf8");
      await use({
        get url() {
          return url;
        },
        dir,
        home,
        container,
        async restart() {
          await docker("restart", "--time", "3", container);
          // Docker may publish the port elsewhere.
          url = await addressOf();
          await waitUntilHealthy(url, container);
        },
        read,
        async drawing(path) {
          try {
            return JSON.parse(await read(path));
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
          }
        },
        async write(path, content) {
          await mkdir(dirname(join(dir, path)), { recursive: true });
          await writeFile(join(dir, path), content);
        },
        async fileStamp(path = DEFAULT_DRAWING) {
          const info = await stat(join(dir, path), { bigint: true });
          return `${info.ino}:${info.mtimeNs}`;
        },
      });

      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach("container.log", { body: await docker("logs", container) });
      }
    } finally {
      await docker("rm", "-f", container).catch(() => {});
      await docker("volume", "rm", "-f", settings).catch(() => {});
      await rm(home, { recursive: true, force: true });
    }
  },
});

export { expect };
