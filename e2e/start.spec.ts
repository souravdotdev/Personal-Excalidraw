import { mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isAbsolute } from "node:path";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { drawingWith } from "./api";
import { docker } from "./docker";
import { expect, test, type Launcher, type Run } from "./launcher";
import { connect, resultOf } from "./mcp";

// Each start builds and runs a container.
test.setTimeout(180_000);

async function succeeds(starting: Promise<Run>) {
  const run = await starting;
  expect(run.code, run.output).toBe(0);
  return run;
}

const containers = (launcher: Launcher) =>
  docker("ps", "-aq", "--filter", `name=${launcher.container}`);

/** The app can only see `folder`: a drawing made in the app lands there. */
async function expectDrawingsIn(launcher: Launcher, folder: string, name = "New.excalidraw") {
  const created = await fetch(`${launcher.url}/api/drawing?path=${name}`, {
    method: "POST",
    body: drawingWith("box"),
  });
  expect(created.status).toBe(201);
  expect(await readdir(folder)).toContain(name);
  // The app is given the home folder, at its own path, and a place for its settings: no more.
  const mounts: { Type: string; Source: string; Destination: string }[] = JSON.parse(
    await docker("inspect", "--format", "{{json .Mounts}}", launcher.container),
  );
  expect(mounts.map((mount) => mount.Type).sort()).toEqual(["bind", "volume"]);
  const bind = mounts.find((mount) => mount.Type === "bind")!;
  expect(bind.Destination).toBe(launcher.home);
  expect(await realpath(bind.Source)).toBe(await realpath(launcher.home));
}

test("the first run asks for a folder, starts the app and opens the browser", async ({ launcher }) => {
  const drawings = await launcher.folder("Drawings");
  await launcher.willChoose(drawings);

  await succeeds(launcher.start());

  expect(await launcher.dialogs()).toBe(1);
  expect(await launcher.opened()).toEqual([`ready ${launcher.url}`]);
  await expectDrawingsIn(launcher, drawings);
});

test("says how to connect Claude Code and Claude Desktop", async ({ launcher }) => {
  await launcher.willChoose(await launcher.folder("Drawings"));

  const { output } = await succeeds(launcher.start());

  expect(output).toContain(`claude mcp add --transport http --scope user excalidraw ${launcher.url}/mcp`);

  // The Claude Desktop settings work exactly as printed.
  const settings = JSON.parse(output.match(/^\{\n {2}"mcpServers"[\s\S]*?^\}$/m)![0]);
  const { command, args } = settings.mcpServers.excalidraw;
  // Claude Desktop doesn't search the shell's PATH.
  expect(isAbsolute(command)).toBe(true);
  const claude = await connect(new StdioClientTransport({ command, args, env: process.env as Record<string, string> }));
  expect(await resultOf(claude, "list_drawings")).toEqual({ folders: [], drawings: [] });
  await claude.close();
});

test("the app is set to come back after Docker restarts", async ({ launcher }) => {
  await launcher.willChoose(await launcher.folder("Drawings"));

  await succeeds(launcher.start());

  const policy = await docker("inspect", "--format", "{{.HostConfig.RestartPolicy.Name}}", launcher.container);
  expect(policy).toBe("unless-stopped");
});

test("doesn't open the browser if the app fails to start", async ({ launcher }) => {
  await launcher.willChoose(await launcher.folder("Drawings"));

  // A port that doesn't exist, so Docker can't start the container.
  const run = await launcher.start([], { APP_PORT: "70000" });

  expect(run.code).toBe(1);
  expect(run.output).toContain("Personal Excalidraw didn't start.");
  expect(await launcher.opened()).toEqual([]);
});

test("later runs reuse the chosen folder", async ({ launcher }) => {
  const drawings = await launcher.folder("Drawings");
  await launcher.willChoose(drawings);
  await succeeds(launcher.start());

  await launcher.willChoose(null);
  await succeeds(launcher.start());

  expect(await launcher.dialogs()).toBe(1);
  await expectDrawingsIn(launcher, drawings);
});

test("keeps other settings in .env, such as the port", async ({ launcher }) => {
  await launcher.writeSettings(`APP_PORT=${new URL(launcher.url).port}\n`);
  const fromFileOnly = { APP_PORT: undefined };
  await launcher.willChoose(await launcher.folder("First"));
  await succeeds(launcher.start([], fromFileOnly));

  await launcher.willChoose(await launcher.folder("Second"));
  await succeeds(launcher.start(["--choose-folder"], fromFileOnly));

  expect(await launcher.opened()).toEqual([`ready ${launcher.url}`, `ready ${launcher.url}`]);
});

test("cancelling the dialog starts nothing and exits cleanly", async ({ launcher }) => {
  await launcher.willChoose(null);

  const run = await succeeds(launcher.start());

  expect(run.output.trim()).toBe("No folder chosen, so nothing was changed.");
  expect(await containers(launcher)).toBe("");
  expect(await launcher.opened()).toEqual([]);

  // Nothing was remembered, so the next run asks again.
  await succeeds(launcher.start());
  expect(await launcher.dialogs()).toBe(2);
});

test("says so when Docker isn't running, before asking anything", async ({ launcher }) => {
  await launcher.willChoose(await launcher.folder("Drawings"));

  // Points the real Docker CLI at a daemon that isn't there.
  const run = await launcher.start([], { DOCKER_HOST: "unix:///nonexistent/docker.sock" });

  expect(run.code).toBe(1);
  expect(run.output.trim()).toBe(
    "Docker isn't running. Open OrbStack or Docker Desktop, wait for it to start, then run ./start.sh again.",
  );
  expect(await launcher.dialogs()).toBe(0);
  expect(await launcher.opened()).toEqual([]);
});

test("asks again when the remembered folder is gone", async ({ launcher }) => {
  const old = await launcher.folder("Old");
  await launcher.willChoose(old);
  await succeeds(launcher.start());
  await rm(old, { recursive: true });

  const replacement = await launcher.folder("Replacement");
  await launcher.willChoose(replacement);
  const run = await succeeds(launcher.start());

  expect(run.output).toContain(`Your drawings folder is no longer there: ${old}`);
  expect(await launcher.dialogs()).toBe(2);
  await expectDrawingsIn(launcher, replacement);
});

for (const name of ["Sam's drawings", `Sam's "best" $HOME \${x} #1 drawings`]) {
  test(`works with a folder called ${name}`, async ({ launcher }) => {
    const drawings = await launcher.folder(name);
    await launcher.willChoose(drawings);
    await succeeds(launcher.start());
    await expectDrawingsIn(launcher, drawings, "First.excalidraw");

    // The remembered path reads back exactly, both here and in Docker Compose.
    await succeeds(launcher.start());
    expect(await launcher.dialogs()).toBe(1);
    await expectDrawingsIn(launcher, drawings, "Second.excalidraw");
    await launcher.compose("down");
    expect(await containers(launcher)).toBe("");
  });
}

test("--choose-folder switches to a different folder, which is then remembered", async ({ launcher }) => {
  const first = await launcher.folder("First");
  const second = await launcher.folder("Second");
  await launcher.willChoose(first);
  await succeeds(launcher.start());

  await launcher.willChoose(second);
  await succeeds(launcher.start(["--choose-folder"]));
  await expectDrawingsIn(launcher, second, "In-second.excalidraw");

  await succeeds(launcher.start());
  expect(await launcher.dialogs()).toBe(2);
  await expectDrawingsIn(launcher, second, "Still-second.excalidraw");
});

test("--no-open starts the app and says where it is, without opening the browser", async ({ launcher }) => {
  const drawings = await launcher.folder("Drawings");
  await launcher.willChoose(drawings);

  const { output } = await succeeds(launcher.start(["--no-open"]));

  expect(output).toContain(`Personal Excalidraw is running at ${launcher.url}`);
  expect(output).toContain(`claude mcp add --transport http --scope user excalidraw ${launcher.url}/mcp`);
  expect(output).toContain('"mcpServers"');
  await expectDrawingsIn(launcher, drawings);
  expect(await launcher.opened()).toEqual([]);
});

for (const options of [["--no-open", "--choose-folder"], ["--choose-folder", "--no-open"]]) {
  test(`${options.join(" ")} asks for a folder and doesn't open the browser`, async ({ launcher }) => {
    await launcher.willChoose(await launcher.folder("First"));
    await succeeds(launcher.start(["--no-open"]));

    const second = await launcher.folder("Second");
    await launcher.willChoose(second);
    await succeeds(launcher.start(options));

    expect(await launcher.dialogs()).toBe(2);
    await expectDrawingsIn(launcher, second);
    expect(await launcher.opened()).toEqual([]);
  });
}

for (const options of [
  ["--no-opne"],
  ["--no-open", "--unknown"],
  ["--no-open", "--no-open"],
  ["--choose-folder", "--choose-folder"],
  ["--choose-folder", "--no-open", "--choose-folder"],
]) {
  test(`refuses ${options.join(" ")} and says which options there are`, async ({ launcher }) => {
    await launcher.willChoose(await launcher.folder("Drawings"));

    const run = await launcher.start(options);

    expect(run.code).toBe(2);
    expect(run.output.trim()).toBe("Usage: ./start.sh [--choose-folder] [--no-open]");
    expect(await launcher.dialogs()).toBe(0);
    expect(await containers(launcher)).toBe("");
    expect(await launcher.opened()).toEqual([]);
  });
}

test("says that the folder can be changed in the app", async ({ launcher }) => {
  await launcher.willChoose(await launcher.folder("Drawings"));

  const { output } = await succeeds(launcher.start());

  expect(output).toContain("you can pick another one in the sidebar");
});

test("refuses a folder the app couldn't see, and says how to fix it", async ({ launcher }) => {
  const elsewhere = await mkdtemp(join(tmpdir(), "excalidraw-outside-"));
  try {
    await launcher.willChoose(elsewhere);

    const run = await launcher.start();

    expect(run.code).toBe(1);
    expect(run.output).toContain("HOME_DIR");
    expect(run.output).toContain(elsewhere);
    expect(await containers(launcher)).toBe("");
  } finally {
    await rm(elsewhere, { recursive: true, force: true });
  }
});

test("HOME_DIR in .env narrows what the app can see", async ({ launcher }) => {
  const inside = await launcher.folder("Narrow/Drawings");
  await launcher.writeSettings(`HOME_DIR="${join(launcher.home, "Narrow")}"\n`);
  await launcher.willChoose(await launcher.folder("Wide"));
  const env = { HOME_DIR: undefined };

  expect((await launcher.start([], env)).output).toContain("outside");

  await launcher.willChoose(inside);
  await succeeds(launcher.start([], env));
  const listing = await (await fetch(`${launcher.url}/api/browse`, { headers: { "X-Excalidraw-App": "1" } })).json();
  expect(listing.root).toBe(join(launcher.home, "Narrow"));
});

test("plain docker compose works with what start.sh left in .env", async ({ launcher }) => {
  const drawings = await launcher.folder("Drawings");
  await launcher.willChoose(drawings);
  await succeeds(launcher.start());
  await launcher.compose("down");

  await launcher.compose("up", "-d", "--wait");

  await expectDrawingsIn(launcher, drawings, "From-compose.excalidraw");
});
