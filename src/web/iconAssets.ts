// What Claude's icon elements need from the server before anything is changed:
// the picture or the shapes. Loading them first means an unknown id fails the
// whole request while the drawing is still untouched.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";
import type { ElementSpec } from "../shared/protocol";
import { ApiError } from "./api";
import { loadIcon } from "./insertIcon";
import { loadShape } from "./insertShape";

export type IconAsset =
  | { kind: "image"; file: BinaryFileData; width: number; height: number }
  /** Fresh elements at the library's coordinates. */
  | { kind: "elements"; elements: ExcalidrawElement[] };

async function load(id: string): Promise<IconAsset> {
  try {
    return { kind: "elements", elements: (await loadShape(id)).elements };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  return { kind: "image", ...(await loadIcon(id)) };
}

/** The asset for each `icon` element of `specs`. Throws, naming the icon, if one doesn't exist. */
export async function loadIconAssets(specs: readonly ElementSpec[]): Promise<Map<ElementSpec, IconAsset>> {
  const assets = new Map<ElementSpec, IconAsset>();
  // A picture is the same every time; shapes get new ids for each use.
  const pictures = new Map<string, IconAsset>();
  for (const spec of specs) {
    if (spec.type !== "icon") continue;
    if (!spec.icon) throw new Error('An element of type "icon" needs `icon`, an id from search_icons.');
    try {
      const asset = pictures.get(spec.icon) ?? (await load(spec.icon));
      if (asset.kind === "image") pictures.set(spec.icon, asset);
      assets.set(spec, asset);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw new Error(`There is no icon called "${spec.icon}". Nothing was changed. Use search_icons to find an id.`);
      }
      throw error;
    }
  }
  return assets;
}
