import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "./fixtures";

// Resolves the configuration the way `docker compose up` would, without starting anything.
test("the app's port is published on the loopback interface only", async () => {
  const { stdout } = await promisify(execFile)("docker", ["compose", "config", "--format", "json"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, DRAWINGS_DIR: tmpdir() },
  });

  const services: { ports?: { host_ip?: string }[]; network_mode?: string }[] = Object.values(JSON.parse(stdout).services);
  const ports = services.flatMap((service) => service.ports ?? []);
  expect(ports.length).toBeGreaterThan(0);
  expect(ports.map((port) => port.host_ip)).toEqual(ports.map(() => "127.0.0.1"));
  // Host networking would expose the port without publishing it.
  expect(services.map((service) => service.network_mode)).not.toContain("host");
});

async function mounts(env: Record<string, string | undefined>) {
  const { stdout } = await promisify(execFile)("docker", ["compose", "config", "--format", "json"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, DRAWINGS_DIR: tmpdir(), ...env },
  });
  const { app } = JSON.parse(stdout).services;
  return { volumes: app.volumes as { type: string; source: string; target: string }[], env: app.environment };
}

test("the home folder is mounted at its own path, and the app may browse only inside it", async () => {
  const { volumes, env } = await mounts({ HOME_DIR: undefined });
  const home = process.env.HOME!;

  expect(volumes).toContainEqual(expect.objectContaining({ type: "bind", source: home, target: home }));
  expect(env.BROWSE_ROOT).toBe(home);
});

test("HOME_DIR narrows the folder that is mounted and browsable", async () => {
  const { volumes, env } = await mounts({ HOME_DIR: "/Users/sam/Work" });

  expect(volumes).toContainEqual(expect.objectContaining({ type: "bind", source: "/Users/sam/Work", target: "/Users/sam/Work" }));
  expect(volumes.filter((v) => v.type === "bind")).toHaveLength(1);
  expect(env.BROWSE_ROOT).toBe("/Users/sam/Work");
});

test("the chosen folder is remembered in a volume outside the drawings", async () => {
  const { volumes } = await mounts({});

  expect(volumes).toContainEqual(expect.objectContaining({ type: "volume", target: "/settings" }));
});
