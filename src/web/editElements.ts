// Works out what a drawing looks like after one of Claude's edits. Nothing is
// applied here: the caller gets the complete next list of elements, checked,
// and puts it in the editor with a single `updateScene`, which makes it one
// undo step. See the spike notes for why each workaround is here.
import { convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawArrowElement, ExcalidrawElement, ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";
import type { DrawingEdit, EditResult, ElementChange, ElementSpec } from "../shared/protocol";
import { edgePoint, GAP, isLabel, LABEL_OF, toElementsAmong } from "./claudeRequests";
import type { IconAsset } from "./iconAssets";

/**
 * Any kind of element, with the properties that only some kinds have, read
 * here where the id or the surroundings say which kind it is.
 */
type El = ExcalidrawElement &
  Partial<Pick<ExcalidrawTextElement, "fontSize" | "fontFamily" | "textAlign" | "verticalAlign" | "text" | "originalText">> &
  Partial<Pick<ExcalidrawArrowElement, "points" | "startBinding" | "endBinding">>;

/** `newElementWith` for the loosely typed elements used here. */
const changed = (element: El, patch: Record<string, unknown>) => newElementWith(element, patch as never) as El;

const centre = (element: El): [number, number] => [element.x + element.width / 2, element.y + element.height / 2];

const GEOMETRY = ["x", "y", "width", "height", "angle"] as const;
const CONTAINERS = ["rectangle", "ellipse", "diamond", "arrow"];

/** What `update` may set directly on an element. The rest has code of its own. */
const PLAIN = [
  "x", "y", "width", "height", "strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle",
  "roughness", "opacity",
] as const;

function boundTextOf(element: El, byId: Map<string, El>): El | undefined {
  const reference = element.boundElements?.find((bound: { type: string; id: string }) => {
    return bound.type === "text" && byId.get(bound.id) && !byId.get(bound.id)!.isDeleted;
  });
  return reference && byId.get(reference.id);
}

/**
 * Sets, creates or (with "") removes the label of a shape or arrow, and lays it
 * out again. The editor does the layout when making an element, so a scratch
 * copy of the container is made with the new label and its text copied over.
 */
function setLabel(byId: Map<string, El>, id: string, label: string, style: Record<string, unknown> = {}) {
  const element = byId.get(id)!;
  const old = boundTextOf(element, byId);
  if (label === "") {
    if (!old) return;
    byId.set(old.id, changed(old, { isDeleted: true }));
    byId.set(id, changed(element, { boundElements: (element.boundElements ?? []).filter((b: { id: string }) => b.id !== old.id) }));
    return;
  }
  const kept = old
    ? { fontSize: old.fontSize, fontFamily: old.fontFamily, textAlign: old.textAlign, verticalAlign: old.verticalAlign, strokeColor: old.strokeColor }
    : { strokeColor: element.strokeColor };
  const scratch = convertToExcalidrawElements(
    [{
      type: element.type, id, x: element.x, y: element.y, width: element.width, height: element.height,
      angle: element.angle, strokeWidth: element.strokeWidth,
      ...(element.points ? { points: element.points } : {}),
      label: { text: label, ...kept, ...style },
    } as never],
    { regenerateIds: false },
  ) as El[];
  const box = scratch.find((candidate) => candidate.id === id)!;
  const text = scratch.find((candidate) => candidate.type === "text")!;
  const size = element.type === "arrow" ? {} : { width: box.width, height: box.height };
  if (old) {
    const { x, y, width, height, originalText, angle } = text;
    byId.set(old.id, changed(old, { x, y, width, height, originalText, angle, text: text.text, ...style }));
    byId.set(id, changed(element, size));
  } else {
    byId.set(text.id, { ...text, groupIds: element.groupIds, frameId: element.frameId });
    byId.set(id, changed(element, { ...size, boundElements: [...(element.boundElements ?? []), { type: "text", id: text.id }] }));
  }
}

/** A free text element's size follows its words, so measure them again. */
function setText(byId: Map<string, El>, id: string, text: string, fontSize: number) {
  const element = byId.get(id)!;
  const [scratch] = convertToExcalidrawElements(
    [{ type: "text", id, x: element.x, y: element.y, text, fontSize, fontFamily: element.fontFamily, textAlign: element.textAlign } as never],
    { regenerateIds: false },
  ) as El[];
  byId.set(id, changed(element, {
    text: scratch.text, originalText: scratch.originalText, width: scratch.width, height: scratch.height, fontSize,
  }));
}

/**
 * Puts the ends of arrows back at the edges of the shapes they are bound to:
 * those touching a shape in `moved`. `updateScene` doesn't do that itself.
 */
function rerouteArrows(byId: Map<string, El>, moved: ReadonlySet<string>) {
  for (const arrow of [...byId.values()]) {
    if (arrow.isDeleted || arrow.type !== "arrow") continue;
    const start = arrow.startBinding && byId.get(arrow.startBinding.elementId);
    const end = arrow.endBinding && byId.get(arrow.endBinding.elementId);
    if (!(start && moved.has(start.id)) && !(end && moved.has(end.id))) continue;
    const points: [number, number][] = arrow.points.map(([px, py]: number[]) => [arrow.x + px, arrow.y + py]);
    const last = points.length - 1;
    const from: [number, number] = points.length > 2 ? points[1] : end ? centre(end) : points[last];
    const to: [number, number] = points.length > 2 ? points[last - 1] : start ? centre(start) : points[0];
    if (start) points[0] = edgePoint(start, from);
    if (end) points[last] = edgePoint(end, to);
    const relative = points.map(([x, y]) => [x - points[0][0], y - points[0][1]]);
    const xs = relative.map((point) => point[0]);
    const ys = relative.map((point) => point[1]);
    byId.set(arrow.id, changed(arrow, {
      x: points[0][0],
      y: points[0][1],
      points: relative,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      startBinding: start ? { ...arrow.startBinding, focus: 0, gap: GAP } : arrow.startBinding,
      endBinding: end ? { ...arrow.endBinding, focus: 0, gap: GAP } : arrow.endBinding,
    }));
    const label = boundTextOf(arrow, byId);
    if (label) setLabel(byId, arrow.id, label.originalText!);
  }
}

/** Throws, naming the first thing in the edit that can't be done. Nothing has changed by then. */
function check(byId: Map<string, El>, { update = [], remove = [] }: DrawingEdit) {
  const live = (id: string) => byId.has(id) && !byId.get(id)!.isDeleted;
  const missing = [...remove, ...update.map(({ id }) => id)].filter((id) => !live(id));
  if (missing.length > 0) {
    throw new Error(`The drawing has no element with the id ${[...new Set(missing)].map((id) => `"${id}"`).join(", ")}.`);
  }
  for (const id of new Set([...remove, ...update.map(({ id }) => id)])) {
    const element = byId.get(id)!;
    if (element.type === "text" && element.containerId) {
      throw new Error(`"${id}" is the label of "${element.containerId}". Change or remove it through that element's \`label\`.`);
    }
  }
  const removing = new Set(remove);
  for (const { id } of update) {
    if (removing.has(id)) throw new Error(`"${id}" is both updated and removed.`);
  }
  for (const change of update) {
    const element = byId.get(change.id)!;
    if (change.label !== undefined && !CONTAINERS.includes(element.type)) {
      const hint = element.type === "text" ? " Use `text`." : "";
      throw new Error(`"${change.id}" is ${element.type === "text" ? "free text" : `a ${element.type}`} and has no \`label\`.${hint}`);
    }
    if (change.text !== undefined && element.type !== "text") {
      throw new Error(`Only a \`text\` element has \`text\`. Use \`label\` for words in a shape or on an arrow ("${change.id}").`);
    }
    if (element.type === "text" && (change.width !== undefined || change.height !== undefined)) {
      throw new Error(`Text is sized by its words and \`fontSize\`, so "${change.id}" can't be given a width or height.`);
    }
    if (change.fontSize !== undefined && element.type !== "text" && !boundTextOf(element, byId) && change.label === undefined) {
      throw new Error(`"${change.id}" has no text to give a \`fontSize\`.`);
    }
  }
}

/**
 * The elements after `edit`, with what changed. `existing` is every element of
 * the drawing, deleted ones too. Throws if the edit can't be made, in which
 * case nothing is to be applied. Fonts must be loaded first.
 */
export function planEdit(
  existing: readonly ExcalidrawElement[],
  edit: DrawingEdit,
  assets?: ReadonlyMap<ElementSpec, IconAsset>,
): { elements: El[]; files: BinaryFileData[] } & Omit<EditResult, "path" | "saved"> {
  const { add = [], update = [], remove = [] } = edit;
  const byId = new Map((existing as readonly El[]).map((element) => [element.id, element]));
  check(byId, edit);

  // Remove: a soft delete that takes labels along and unhooks arrows.
  const removing = new Set(remove);
  for (const id of remove) {
    const text = boundTextOf(byId.get(id)!, byId);
    if (text) removing.add(text.id);
    // The words under an icon.
    for (const [other, element] of byId) if (element.customData?.[LABEL_OF] === id) removing.add(other);
  }
  for (const [id, element] of byId) {
    if (removing.has(id)) {
      byId.set(id, changed(element, { isDeleted: true }));
      continue;
    }
    const patch: Record<string, unknown> = {};
    if (element.boundElements?.some((bound: { id: string }) => removing.has(bound.id))) {
      patch.boundElements = element.boundElements.filter((bound: { id: string }) => !removing.has(bound.id));
    }
    if (removing.has(element.startBinding?.elementId ?? "")) patch.startBinding = null;
    if (removing.has(element.endBinding?.elementId ?? "")) patch.endBinding = null;
    if (Object.keys(patch).length > 0) byId.set(id, changed(element, patch));
  }

  // Update.
  const moved = new Set<string>();
  for (const change of update) applyChange(byId, change, moved);
  rerouteArrows(byId, moved);

  // Add, last, so that new arrows meet the shapes where they now are.
  const live = [...byId.values()].filter((element) => !element.isDeleted);
  const { created, attached, files } = toElementsAmong(add, live, assets);
  for (const [id, boundElements] of attached) byId.set(id, changed(byId.get(id)!, { boundElements }));
  for (const element of created as El[]) byId.set(element.id, element);

  return {
    elements: [...byId.values()],
    files,
    added: created.filter((element) => !isLabel(element)).map((element) => element.id),
    updated: [...new Set(update.map(({ id }) => id))],
    removed: [...new Set(remove)],
  };
}

function applyChange(byId: Map<string, El>, change: ElementChange, moved: Set<string>) {
  const { id, label, text, fontSize } = change;
  const before = byId.get(id)!;
  const patch: Record<string, unknown> = {};
  for (const key of PLAIN) if (change[key] !== undefined) patch[key] = change[key];
  byId.set(id, changed(before, patch));

  // The words under an icon go where it goes.
  const dx = ((patch.x as number | undefined) ?? before.x) - before.x;
  const dy = ((patch.y as number | undefined) ?? before.y) - before.y;
  if (dx || dy) {
    for (const [other, element] of byId) {
      if (element.customData?.[LABEL_OF] === id) byId.set(other, changed(element, { x: element.x + dx, y: element.y + dy }));
    }
  }

  const boundLabel = boundTextOf(byId.get(id)!, byId);
  if (before.type === "text") {
    if (text !== undefined || fontSize !== undefined) setText(byId, id, text ?? before.originalText, fontSize ?? before.fontSize);
  } else if (label !== undefined) {
    setLabel(byId, id, label, fontSize === undefined ? {} : { fontSize });
  } else if (boundLabel && fontSize !== undefined) {
    setLabel(byId, id, boundLabel.originalText!, { fontSize });
  } else if (boundLabel && GEOMETRY.some((key) => byId.get(id)![key] !== before[key])) {
    // Resized or moved: lay the label out again.
    setLabel(byId, id, boundLabel.originalText!);
  }
  if (GEOMETRY.some((key) => byId.get(id)![key] !== before[key])) moved.add(id);
}
