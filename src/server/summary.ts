// A drawing as Claude reads it: what is there and what connects to what,
// without the editor's styling and bookkeeping.

/** The fields used here. Files written by other tools may leave any of them out. */
interface Element {
  id: string;
  type: string;
  isDeleted?: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  /** Text as displayed, with the line breaks added to fit its container. */
  text?: string;
  /** Text as typed. */
  originalText?: string;
  /** On a label: the shape or arrow it belongs to. */
  containerId?: string | null;
  /** On a frame: its title. */
  name?: string | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
}

export function summarise(elements: Element[]) {
  const live = new Map(elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const textOf = (e: Element) => e.originalText ?? e.text ?? "";

  const labels = new Map<string, string>();
  const isLabel = (e: Element) => e.type === "text" && live.has(e.containerId ?? "");
  for (const e of live.values()) {
    if (isLabel(e)) labels.set(e.containerId!, textOf(e));
  }

  const box = (e: Element) => ({
    x: Math.round(e.x ?? 0),
    y: Math.round(e.y ?? 0),
    width: Math.round(e.width ?? 0),
    height: Math.round(e.height ?? 0),
  });
  const label = (e: Element) => {
    const text = labels.get(e.id) ?? e.name;
    return text ? { label: text } : {};
  };
  /** The id of the element an arrow's end is attached to. */
  const end = (binding: Element["startBinding"]) =>
    binding && live.has(binding.elementId) ? binding.elementId : null;

  const shapes = [];
  const texts = [];
  const connections = [];
  for (const e of live.values()) {
    if (isLabel(e)) continue;
    if (e.type === "text") {
      texts.push({ id: e.id, text: textOf(e), ...box(e) });
    } else if (e.type === "arrow") {
      const ends = { from: end(e.startBinding), to: end(e.endBinding) };
      connections.push({ id: e.id, type: e.type, ...ends, ...label(e), ...box(e) });
    } else {
      shapes.push({ id: e.id, type: e.type, ...label(e), ...box(e) });
    }
  }
  return { shapes, texts, connections };
}
