// The name written under an icon, in Excalidraw's own hand-drawn font.
import { convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/** Marks the text under an icon, so that it can be told apart from what Claude added itself. */
export const LABEL_OF = "labelFor";

/** The space between an icon and its name. */
export const LABEL_GAP = 8;

/** Text is measured on a canvas, so the font has to be there first. */
export const loadLabelFont = () => document.fonts.load('20px "Excalifont"').catch(() => []);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The name under `box`, centred. It is linked to its icon (`imageId`) by
 * `customData`, and grouped with it when a `groupId` is given, so that the two
 * move together.
 */
export function iconLabel(options: {
  text: string;
  imageId: string;
  box: Box;
  groupId?: string;
  fontSize?: number;
  strokeColor?: string;
}): ExcalidrawElement {
  const { text, imageId, box, groupId, fontSize, strokeColor } = options;
  const [label] = convertToExcalidrawElements(
    [
      {
        type: "text",
        id: `${imageId}-label`,
        text,
        x: 0,
        y: 0,
        fontFamily: FONT_FAMILY.Excalifont,
        ...(fontSize !== undefined && { fontSize }),
        ...(strokeColor !== undefined && { strokeColor }),
      } as unknown as ExcalidrawElementSkeleton,
    ],
    { regenerateIds: false },
  );
  return {
    ...label,
    x: box.x + box.width / 2 - label.width / 2,
    y: box.y + box.height + LABEL_GAP,
    ...(groupId && { groupIds: [groupId] }),
    customData: { [LABEL_OF]: imageId },
  } as ExcalidrawElement;
}
