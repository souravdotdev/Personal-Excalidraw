import { useState } from "react";
import type { TreeNode } from "../shared/protocol";
import type { Actions } from "./workspace";

interface Props {
  tree: TreeNode[];
  /** The drawing being shown. */
  openPath: string | undefined;
  actions: Actions;
}

/** The sidebar: the drawings folder as a tree. */
export function FileBrowser({ tree, openPath, actions }: Props) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();

  async function perform(action: () => Promise<void>) {
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  function toggle(path: string) {
    const next = new Set(closed);
    if (!next.delete(path)) next.add(path);
    setClosed(next);
  }

  function list(nodes: TreeNode[]) {
    return (
      <ul>
        {nodes.map((node) => {
          const isOpenFolder = node.type === "folder" && !closed.has(node.path);
          return (
            <li key={node.path} data-path={node.path}>
              <div className="entry">
                {node.type === "folder" ? (
                  <button className="entry-name" aria-expanded={isOpenFolder} onClick={() => toggle(node.path)}>
                    <span aria-hidden="true">{isOpenFolder ? "▾" : "▸"} </span>
                    {node.name}
                  </button>
                ) : (
                  <button
                    className="entry-name"
                    aria-current={node.path === openPath ? "page" : undefined}
                    onClick={() => perform(() => actions.open(node.path))}
                  >
                    {node.name}
                  </button>
                )}
              </div>
              {node.type === "folder" && isOpenFolder && list(node.children)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <nav className="file-browser" aria-label="Drawings">
      {error && <p role="alert">{error}</p>}
      <div className="file-tree">{list(tree)}</div>
    </nav>
  );
}
