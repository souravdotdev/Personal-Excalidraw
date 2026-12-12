// The quick switcher: Cmd+P, or the sidebar's search button, to open a drawing by name or by what is in it.
import type { Page } from "@playwright/test";
import { drawingWith } from "./api";
import { expectOpen, openApp } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";

const switcher = (page: Page) => page.getByRole("dialog", { name: "Quick switcher" });
const input = (page: Page) => switcher(page).getByRole("combobox", { name: "Find a drawing" });
const results = (page: Page) => switcher(page).getByRole("option");

test("Cmd+P opens the switcher, and Enter opens the drawing found", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Kubernetes.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await page.keyboard.press("ControlOrMeta+P");
  await expect(switcher(page)).toBeVisible();
  await expect(input(page)).toBeFocused();
  await input(page).fill("kubernets");
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText("Kubernetes");
  await expect(results(page).first()).toContainText("Work");
  await input(page).press("Enter");

  await expect(switcher(page)).toBeHidden();
  await expectOpen(page, "Work/Kubernetes.excalidraw");
});
