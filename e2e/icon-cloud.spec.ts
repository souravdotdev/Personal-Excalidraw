// These need the image build to have reached AWS's and Microsoft's download servers.
import { COMMON_ICONS } from "../src/server/common-icons";
import { openApp } from "./editor";
import { searchIcons } from "./icons";
import { expect, test, type App } from "./fixtures";

const ids = (result: { icons: { id: string }[] }) => result.icons.map((icon) => icon.id);

async function expectSvg(app: App, id: string) {
  const response = await fetch(`${app.url}/api/icons/svg?id=${id}`);
  expect.soft(response.status, id).toBe(200);
  expect.soft(await response.text(), id).toMatch(/^<svg [^>]*viewBox="[\d. -]+"/);
}

test("AWS services and resources are found by name and served as SVG", async ({ app }) => {
  expect(ids(await searchIcons(app, { q: "lambda" }))).toContain("aws:aws-lambda");
  expect(ids(await searchIcons(app, { q: "application load balancer" }))).toContain(
    "aws:elastic-load-balancing-application-load-balancer",
  );
  const [lambda] = (await searchIcons(app, { q: "aws lambda", category: "aws" })).icons;
  expect(lambda).toEqual({ id: "aws:aws-lambda", kind: "image", name: "aws lambda", set: "AWS", category: "aws" });
  await expectSvg(app, "aws:aws-lambda");
  await expectSvg(app, "aws:elastic-load-balancing-application-load-balancer");
});

test("every common icon from AWS and Azure exists", async ({ app }) => {
  const listed = COMMON_ICONS.filter((id) => /^(aws|azure):/.test(id));
  expect(listed.length).toBeGreaterThan(0);
  for (const id of listed) await expectSvg(app, id);
});

test("AWS and Azure icons are inserted from the sidebar like any other", async ({ page, app }) => {
  await openApp(page, app);
  await page.getByTitle("Icons", { exact: true }).click();
  const categories = page.getByRole("group", { name: "Icon category" });
  const search = page.getByRole("searchbox", { name: "Search icons" });
  const images = async () => (await app.drawing())?.elements.filter((e) => e.type === "image" && !e.isDeleted) ?? [];

  await categories.getByRole("button", { name: "AWS" }).click();
  await search.fill("lambda");
  await page.getByRole("button", { name: "Insert aws lambda (AWS)", exact: true }).click();
  await expect.poll(async () => (await images()).length).toBe(1);

  await categories.getByRole("button", { name: "Azure" }).click();
  await search.fill("key vaults");
  await page.getByRole("button", { name: "Insert key vaults (Azure)", exact: true }).click();
  await expect.poll(async () => (await images()).length).toBe(2);

  // Both are embedded in the drawing's file.
  await expect
    .poll(async () => Object.values((await app.drawing())!.files).map((file) => file.mimeType))
    .toEqual(["image/svg+xml", "image/svg+xml"]);
});

test("the usual abbreviations find cloud services", async ({ app }) => {
  // What someone types, and the icon they expect near the top of its category.
  const expected = {
    s3: "aws:amazon-simple-storage-service",
    sqs: "aws:amazon-simple-queue-service",
    sns: "aws:amazon-simple-notification-service",
    eks: "aws:amazon-elastic-kubernetes-service",
    ecs: "aws:amazon-elastic-container-service",
    iam: "aws:aws-identity-and-access-management",
    alb: "aws:elastic-load-balancing-application-load-balancer",
    aks: "azure:kubernetes-services",
  };
  for (const [abbreviation, id] of Object.entries(expected)) {
    const category = id.split(":")[0];
    const found = ids(await searchIcons(app, { q: abbreviation, category, limit: 5 }));
    expect.soft(found, `searching "${abbreviation}"`).toContain(id);
  }
});

test("Azure services are found by name and served as SVG", async ({ app }) => {
  expect(ids(await searchIcons(app, { q: "cosmos db" }))).toContain("azure:azure-cosmos-db");
  const [vault] = (await searchIcons(app, { q: "key vaults", category: "azure" })).icons;
  expect(vault).toEqual({ id: "azure:key-vaults", kind: "image", name: "key vaults", set: "Azure", category: "azure" });
  await expectSvg(app, "azure:azure-cosmos-db");
  await expectSvg(app, "azure:key-vaults");
});
