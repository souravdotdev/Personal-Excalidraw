import { searchIcons } from "./icons";
import { expect, test } from "./fixtures";

test("when nothing built in matches, Iconify's icons are offered with their licences", async ({ app }) => {
  const { icons, total } = await searchIcons(app, { q: "narwhal" });

  expect(total).toBe(2);
  expect(icons).toEqual([
    {
      id: "mdi:narwhal",
      name: "narwhal",
      set: "Material Design Icons",
      category: "iconify",
      iconify: { licence: "Apache 2.0" },
    },
    {
      id: "game-icons:narwhal",
      name: "narwhal",
      set: "Game Icons",
      category: "iconify",
      iconify: { licence: "CC BY 3.0" },
    },
  ]);
});

test("Iconify is left alone when something built in matches, or when only browsing", async ({ app, iconify }) => {
  await searchIcons(app, { q: "kubernetes" });
  await searchIcons(app, { q: "k8s" });
  await searchIcons(app, {});
  // Built in, just not in the chosen category.
  await searchIcons(app, { q: "react", category: "gcp" });
  // A chosen category holds built-in icons only.
  await searchIcons(app, { q: "narwhal", category: "gcp" });
  await fetch(`${app.url}/api/icons/svg?id=logos:kubernetes`);

  expect(iconify.requests).toEqual([]);
});
