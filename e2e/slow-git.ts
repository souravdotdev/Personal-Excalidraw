import { docker } from "./docker";
import type { App } from "./fixtures";

/**
 * Makes every git command in the app's container take `seconds` longer, as
 * on a slow or busy disk. The app's own code is untouched.
 */
export async function slowGitDown(app: App, seconds: number) {
  const wrapper = `#!/bin/sh\nsleep ${seconds}\nexec /usr/bin/git.real "$@"\n`;
  await docker(
    "exec", "-u", "root", app.container, "sh", "-c",
    `mv /usr/bin/git /usr/bin/git.real && printf '%s' '${wrapper}' > /usr/bin/git && chmod +x /usr/bin/git`,
  );
}
