import { loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import { useEffect, useState } from "react";
import { ApiError, createDrawing, readDrawing } from "./api";
import { Editor, type OpenDrawing } from "./Editor";

const DEFAULT_DRAWING = "Untitled.excalidraw";

async function readOrCreate(path: string) {
  try {
    return await readDrawing(path);
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "not-found")) throw error;
  }
  const content = serializeAsJSON([], {}, {}, "local");
  try {
    const { hash } = await createDrawing(path, content);
    return { content, hash };
  } catch (error) {
    // Another tab created it first.
    if (error instanceof ApiError && error.code === "exists") return readDrawing(path);
    throw error;
  }
}

async function openDrawing(path: string): Promise<OpenDrawing> {
  const { content, hash } = await readOrCreate(path);
  const data = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
  return { path, hash, data };
}

type State =
  | { status: "loading" }
  | { status: "open"; drawing: OpenDrawing }
  | { status: "error"; message: string };

export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    openDrawing(DEFAULT_DRAWING).then(
      (drawing) => setState({ status: "open", drawing }),
      (error: Error) => setState({ status: "error", message: error.message }),
    );
  }, []);

  if (state.status === "loading") return <div className="message">Opening…</div>;
  // Without an editor there is nothing to autosave, so the file stays as it is.
  if (state.status === "error") {
    return (
      <div className="message" role="alert">
        <h1>Couldn't open {DEFAULT_DRAWING}</h1>
        <p>{state.message}</p>
        <p>The file has not been changed.</p>
      </div>
    );
  }
  return <Editor drawing={state.drawing} />;
}
