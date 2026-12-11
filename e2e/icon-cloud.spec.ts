// These need the image build to have reached AWS's and Microsoft's download servers.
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
  expect(lambda).toEqual({ id: "aws:aws-lambda", name: "aws lambda", set: "AWS", category: "aws" });
  await expectSvg(app, "aws:aws-lambda");
  await expectSvg(app, "aws:elastic-load-balancing-application-load-balancer");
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
  expect(vault).toEqual({ id: "azure:key-vaults", name: "key vaults", set: "Azure", category: "azure" });
  await expectSvg(app, "azure:azure-cosmos-db");
  await expectSvg(app, "azure:key-vaults");
});
