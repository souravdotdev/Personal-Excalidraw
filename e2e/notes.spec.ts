import { openApp, saveStatus } from "./editor";
import { expect, test } from "./fixtures";
import { insertNote, linesOf, pictureOf } from "./snippets";
import { notes } from "./snippets";

const LONG =
  "A queue decouples the producer from the consumer, so that either side can be slow, restart or scale without the other noticing at all.";

const NOTE = [
  "# Queues vs topics",
  "",
  LONG,
  "",
  "- **Queue**: one consumer gets each message",
  "- *Topic*: every subscriber gets it",
  "",
  "1. Produce",
  "2. Consume `ack()`",
  "",
  "> Pick by who needs the message.",
  "",
  "| | Queue | Topic |",
  "|---|---|---|",
  "| Readers | one | all |",
  "| Replay | no | yes |",
].join("\n");

const words = (lines: string[]) => lines.join(" ").replace(/\s+/g, " ").trim();

test("a note with a heading, lists and a table is drawn as a tidy card that keeps its Markdown", async ({ page, app }) => {
  await openApp(page, app);

  await insertNote(page, { source: NOTE });

  await expect.poll(async () => (await notes(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [note] = await notes(app);
  expect(note.customData.snippet).toMatchObject({ kind: "note", source: NOTE });

  const svg = await pictureOf(app, note.fileId);
  // Its fonts travel with it: the hand-drawn one for the heading, and the body's.
  expect(svg).toMatch(/@font-face\{font-family:"Note Excalifont";src:url\(data:font\/woff2;base64,/);
  expect(svg).toMatch(/@font-face\{font-family:"Note Nunito";src:url\(data:font\/woff2;base64,/);
  expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);

  const lines = linesOf(svg).map((line) => line.trim());
  expect(lines[0]).toBe("Queues vs topics");
  // The long paragraph wraps onto more than one line, and loses no word.
  const text = words(lines);
  expect(text).toContain(LONG);
  expect(lines).not.toContain(LONG);
  // Markup is drawn, not shown.
  expect(text).toContain("• Queue: one consumer gets each message");
  expect(text).toContain("• Topic: every subscriber gets it");
  expect(text).toContain("1. Produce");
  expect(text).toContain("2. Consume ack()");
  expect(text).toContain("Pick by who needs the message.");
  expect(text).not.toMatch(/[*`|#>]/);
  // Every table cell is there, in its own place.
  for (const cell of ["Queue", "Topic", "Readers", "one", "all", "Replay", "no", "yes"]) expect(lines).toContain(cell);

  // A card of a sensible reading width.
  expect(note.customData.snippet.width).toBeGreaterThan(300);
  expect(note.customData.snippet.width).toBeLessThanOrEqual(560);
  expect(note.width).toBe(note.customData.snippet.width);
});
