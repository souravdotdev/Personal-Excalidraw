import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  createDrawing,
  createFolder,
  drawingWith,
  etagOf,
  getVersion,
  getVersions,
  move,
  restore,
  saveDrawing,
  setDrawingsFolder,
  trashed,
} from "./api";
import { drawRectangle, openApp } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

/** Runs git on this machine, untouched by the user's own git configuration. */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  const { stdout } = await promisify(execFile)("git", ["-c", "safe.directory=*", ...args], { cwd, env });
  return stdout.trim();
}

/** How many versions the app's private history holds, of all drawings. */
const commits = async (app: App, dir = app.dir) =>
  Number(await git(dir, "--git-dir", join(dir, ".excalidraw-app/history.git"), "rev-list", "--count", "--all"));

/** Saves new content over what the drawing holds now, as the tab would. */
async function edit(app: App, content: string, path = DEFAULT_DRAWING) {
  const response = await saveDrawing(app, content, await etagOf(app, path), path);
  expect(response.ok).toBe(true);
}

const versionCount = async (app: App, path = DEFAULT_DRAWING) => (await getVersions(app, path)).length;

test.describe("after a quiet moment", () => {
  test.use({ appEnv: { HISTORY_QUIET_MS: "1000" } });

  test("an edited drawing gets a version, which holds what was saved", async ({ app }) => {
    await createDrawing(app, drawingWith("first"));
    await expect.poll(() => versionCount(app)).toBe(1);

    await edit(app, drawingWith("second"));

    await expect.poll(() => versionCount(app)).toBe(2);
    const [newest, oldest] = await getVersions(app);
    expect(Date.parse(newest.date)).toBeGreaterThanOrEqual(Date.parse(oldest.date));
    expect(await (await getVersion(app, DEFAULT_DRAWING, newest.id)).text()).toBe(drawingWith("second"));
    expect(await (await getVersion(app, DEFAULT_DRAWING, oldest.id)).text()).toBe(drawingWith("first"));
  });

  test("no version is kept when the drawing ends up as it was", async ({ app }) => {
    await createDrawing(app, drawingWith("first"));
    await expect.poll(() => versionCount(app)).toBe(1);

    await edit(app, drawingWith("second"));
    await edit(app, drawingWith("first"));
    await new Promise((resolve) => setTimeout(resolve, 3000));

    expect(await versionCount(app)).toBe(1);
  });
});

test("a rename or move keeps a version at once, and the history follows the drawing", async ({ app }) => {
  await createDrawing(app, drawingWith("first"), "a.excalidraw");
  await edit(app, drawingWith("second"), "a.excalidraw");
  expect(await versionCount(app, "a.excalidraw")).toBe(0);

  await move(app, "a.excalidraw", "b.excalidraw");
  await createFolder(app, "Work");
  await move(app, "b.excalidraw", "Work/c.excalidraw");

  // The drawing as it was before each step, and after.
  const versions = await getVersions(app, "Work/c.excalidraw");
  expect(versions.map((version) => version.path)).toEqual(["Work/c.excalidraw", "b.excalidraw", "a.excalidraw"]);
  expect(await (await getVersion(app, "Work/c.excalidraw", versions[2].id)).text()).toBe(drawingWith("second"));
});

test("sending to the trash and restoring keep a version at once", async ({ app }) => {
  await createDrawing(app, drawingWith("first"), "a.excalidraw");

  const id = await trashed(app, "a.excalidraw");
  // Kept as it was, then gone.
  expect(await commits(app)).toBe(2);

  await restore(app, id);
  expect(await versionCount(app, "a.excalidraw")).toBe(3);
});

test("changes waiting to be kept are kept when the app stops, and the history survives a restart", async ({ app }) => {
  await createDrawing(app, drawingWith("first"));

  await app.restart();
  expect(await versionCount(app)).toBe(1);

  // Nothing changed this time.
  await app.restart();
  expect(await versionCount(app)).toBe(1);
});

test("each drawings folder has its own history, and switching keeps what was waiting", async ({ app }) => {
  const other = join(app.home, "Other");
  await mkdir(other);
  await createDrawing(app, drawingWith("first"), "a.excalidraw");

  expect((await setDrawingsFolder(app, other)).ok).toBe(true);
  expect(await commits(app)).toBe(1);
  await createDrawing(app, drawingWith("other"), "a.excalidraw");
  await move(app, "a.excalidraw", "b.excalidraw");

  expect(await versionCount(app, "b.excalidraw")).toBe(2);
  expect((await setDrawingsFolder(app, app.dir)).ok).toBe(true);
  expect(await versionCount(app, "a.excalidraw")).toBe(1);
  expect(await versionCount(app, "b.excalidraw")).toBe(0);
});

test("the history is private: a repository of the user's gets no commits and no app files", async ({ app }) => {
  // The user keeps the folder their drawings are in under git.
  await git(app.home, "init", "--quiet");
  await app.write("notes.md", "mine");
  await git(app.home, "add", "--all");
  await git(app.home, "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "--quiet", "-m", "Mine");
  await createDrawing(app, drawingWith("first"), "a.excalidraw");
  await app.write("a.excalidraw.svg", "<svg/>");
  await app.write("a.excalidraw.png", "png");
  await trashed(app, "a.excalidraw");

  expect(await git(app.home, "rev-list", "--count", "HEAD")).toBe("1");
  const untracked = await git(app.home, "status", "--porcelain", "--untracked-files=all");
  expect(untracked).not.toContain(".excalidraw-app");
  // Only drawings go into the app's own history: no exports, other files or app data.
  const kept = await git(app.dir, "--git-dir", join(app.dir, ".excalidraw-app/history.git"), "log", "--all", "--name-only", "--format=");
  expect(kept.split("\n").filter(Boolean)).toEqual(["a.excalidraw", "a.excalidraw"]);
});

test("a lock file left behind by a crash doesn't stop versions being kept", async ({ app }) => {
  await createDrawing(app, drawingWith("first"), "a.excalidraw");
  await move(app, "a.excalidraw", "b.excalidraw");
  const before = await commits(app);
  // As git leaves it when the app is killed in the middle of keeping a version.
  await writeFile(join(app.dir, ".excalidraw-app/history.git/index.lock"), "");

  await edit(app, drawingWith("second"), "b.excalidraw");
  await move(app, "b.excalidraw", "c.excalidraw");

  expect(await commits(app)).toBe(before + 2);
});

test.describe("without git", () => {
  // Where git isn't, so it can't be found.
  test.use({ appEnv: { PATH: "/usr/local/bin" } });

  test("drawings are still saved, and a notice says history isn't working", async ({ page, app }) => {
    await openApp(page, app);

    await drawRectangle(page);

    await expect.poll(async () => (await app.drawing())?.elements.length).toBe(1);
    await expect(page.getByRole("alert").filter({ hasText: "history" })).toContainText(
      "Earlier versions aren't being kept",
    );
  });
});

test("only the app itself may read the history", async ({ app }) => {
  await createDrawing(app, drawingWith("first"), "a.excalidraw");
  await move(app, "a.excalidraw", "b.excalidraw");
  const [version] = await getVersions(app, "b.excalidraw");

  expect((await getVersion(app, "b.excalidraw", version.id, {})).status).toBe(403);
  expect((await fetch(`${app.url}/api/history?path=b.excalidraw`)).status).toBe(403);
  expect((await getVersion(app, "../b.excalidraw", version.id)).status).toBe(400);
  expect((await getVersion(app, "b.excalidraw", "HEAD")).status).toBe(404);
});

test.describe("while editing goes on", () => {
  test.use({ appEnv: { HISTORY_QUIET_MS: "60000", HISTORY_MAX_MS: "1500" } });

  test("versions are still kept every so often", async ({ app }) => {
    await createDrawing(app, drawingWith("start"));
    const until = Date.now() + 5000;
    for (let n = 0; Date.now() < until; n++) {
      await edit(app, drawingWith(`edit ${n}`));
      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    expect(await versionCount(app)).toBeGreaterThanOrEqual(2);
  });
});
