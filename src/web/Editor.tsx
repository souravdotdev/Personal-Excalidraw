import { Excalidraw } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import { DRAWING_EXTENSION } from "../shared/protocol";

export interface OpenDrawing {
  path: string;
  /** Content hash of the file as loaded. */
  hash: string;
  data: ImportedDataState;
}

export function Editor({ drawing }: { drawing: OpenDrawing }) {
  const name = drawing.path.split("/").pop()!.slice(0, -DRAWING_EXTENSION.length);
  return <Excalidraw initialData={drawing.data} name={name} />;
}
