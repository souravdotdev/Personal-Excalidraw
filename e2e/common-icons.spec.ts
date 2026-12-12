// Before anything is typed, the hand-written list of common tech leads.
import { COMMON_ICONS } from "../src/server/common-icons";
import { expect, test } from "./fixtures";
import { searchIcons } from "./icons";

const ids = (result: { icons: { id: string }[] }) => result.icons.map((icon) => icon.id);

/** The AWS and Azure sets are downloaded while building, so may be missing. */
const isOptional = (id: string) => /^(aws|azure):/.test(id);

/** The listed ids, in list order, leaving out optional ones that weren't found. */
const present = (listed: string[], found: string[]) => listed.filter((id) => !isOptional(id) || found.includes(id));

test("All opens on the common icons, in list order", async ({ app }) => {
  const found = ids(await searchIcons(app, { limit: 200 }));

  expect(found.slice(0, 3)).toEqual(["logos:javascript", "logos:typescript-icon", "logos:python"]);
  const common = present(COMMON_ICONS, found);
  expect(found.slice(0, common.length)).toEqual(common);
});

for (const [category, label, sets] of [
  ["tech", "Tech logos", /^(logos|devicon|simple-icons):/],
  ["symbols", "Symbols", /^tabler:/],
] as const) {
  test(`${label} leads with its own common icons`, async ({ app }) => {
    const own = COMMON_ICONS.filter((id) => sets.test(id));
    expect(own.length).toBeGreaterThan(20);

    const found = ids(await searchIcons(app, { category, limit: 200 }));

    expect(found.slice(0, own.length)).toEqual(own);
  });
}
