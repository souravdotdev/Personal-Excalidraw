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
