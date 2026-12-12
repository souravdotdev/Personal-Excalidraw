/**
 * Runs `start.sh` the way a user would, against real Docker, in a throwaway copy
 * of the project. `osascript` and `open` are stubbed, so no dialog or browser
 * window ever appears.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test as base, expect } from "@playwright/test";
import { docker } from "./docker";

const root = fileURLToPath(new URL("..", import.meta.url));

/** What the image build and the start script need. */
const PROJECT_FILES = [
  ".dockerignore",
  "Dockerfile",
  "compose.yaml",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "assets",
  "scripts",
  "src",
  "start.sh",
];

// Answers with the folder the test picked, or fails exactly as the real
// `osascript` does when the user presses Cancel.
const OSASCRIPT_STUB = `#!/bin/sh
echo dialog >> "$STUB_DIR/dialogs"
if [ -f "$STUB_DIR/choice" ]; then
  cat "$STUB_DIR/choice"
else
  echo "0:67: execution error: User cancelled. (-128)" >&2
  exit 1
fi
`;

// Records the address, and whether the app was already answering at that moment.
const OPEN_STUB = `#!/bin/sh
if curl -fs --max-time 5 "$1/api/health" >/dev/null; then ready=ready; else ready=not-ready; fi
echo "$ready $1" >> "$STUB_DIR/opened"
`;

export interface Run {
  code: number;
  output: string;
}

export interface Launcher {
  /** Address the app is expected on. */
  url: string;
  container: string;
  /** The user's "home folder" in this test: the folder the app can see. */
  home: string;
  /** Makes a new empty folder and returns its path. */
  folder(name: string): Promise<string>;
  /** What the user will pick in the next dialogs; null means they press Cancel. */
  willChoose(folder: string | null): Promise<void>;
  start(args?: string[], env?: Record<string, string | undefined>): Promise<Run>;
  /** Writes the project's .env file, as a user editing it would. */
  writeSettings(content: string): Promise<void>;
  /** Runs `docker compose` in the project, as a user would by hand. */
  compose(...args: string[]): Promise<void>;
  /** How many times the folder dialog has appeared. */
  dialogs(): Promise<number>;
  /** Each browser opening, as "ready <url>" or "not-ready <url>". */
  opened(): Promise<string[]>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

const lines = async (file: string) => {
  try {
    return (await readFile(file, "utf8")).split("\n").filter(Boolean);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
};

export const test = base.extend<{ launcher: Launcher }>({
  launcher: async ({}, use) => {
    const id = `excalidraw-start-${randomBytes(4).toString("hex")}`;
    const base = await mkdtemp(join(tmpdir(), `${id}-`));
    // A space and an apostrophe, because the project itself may live in such a path.
    const project = join(base, "Sam's projects", "excalidraw");
    const stubs = join(base, "stubs");
    await mkdir(project, { recursive: true });
    await mkdir(stubs);
    for (const file of PROJECT_FILES) {
      await cp(join(root, file), join(project, file), { recursive: true }).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    // Keeps this test's container and image apart from the user's and other tests'.
    await writeFile(
      join(project, "compose.override.yaml"),
      `services:\n  app:\n    container_name: ${id}\n    image: ${id}\n`,
    );
    for (const [name, script] of [["osascript", OSASCRIPT_STUB], ["open", OPEN_STUB]]) {
      await writeFile(join(stubs, name), script);
      await chmod(join(stubs, name), 0o755);
    }

    const port = await freePort();
    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      PATH: `${stubs}:${process.env.PATH}`,
      STUB_DIR: stubs,
      COMPOSE_PROJECT_NAME: id,
      APP_PORT: String(port),
    };
    delete env.DRAWINGS_DIR;
    // Folders made by the test live in `base`, outside the real home folder.
    env.HOME_DIR = base;

    try {
      await use({
        url: `http://localhost:${port}`,
        container: id,
        home: base,
        async folder(name) {
          const path = join(base, name);
          await mkdir(path, { recursive: true });
          return path;
        },
        async willChoose(folder) {
          // The real dialog returns folders with a trailing slash.
          if (folder === null) await rm(join(stubs, "choice"), { force: true });
          else await writeFile(join(stubs, "choice"), `${folder}/\n`);
        },
        start(args = [], extra = {}) {
          return new Promise((resolve) => {
            execFile(
              join(project, "start.sh"),
              args,
              { env: { ...env, ...extra }, timeout: 150_000, maxBuffer: 64 * 1024 * 1024 },
              (error, stdout, stderr) => {
                const code = error ? (typeof error.code === "number" ? error.code : -1) : 0;
                resolve({ code, output: stdout + stderr });
              },
            );
          });
        },
        writeSettings: (content) => writeFile(join(project, ".env"), content),
        async compose(...args) {
          await promisify(execFile)("docker", ["compose", ...args], { cwd: project, env });
        },
        dialogs: async () => (await lines(join(stubs, "dialogs"))).length,
        opened: () => lines(join(stubs, "opened")),
      });
    } finally {
      await docker("rm", "-f", id).catch(() => {});
      await docker("network", "rm", `${id}_default`).catch(() => {});
      await docker("image", "rm", "-f", id).catch(() => {});
      await docker("volume", "rm", "-f", `${id}_settings`).catch(() => {});
      await rm(base, { recursive: true, force: true });
    }
  },
});

export { expect };
