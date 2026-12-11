// Helpers for paths relative to the drawings folder. "" is the folder itself.
import { DRAWING_EXTENSION, type TreeNode } from "../shared/protocol";

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

export const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

export const drawingName = (path: string) => fileName(path).slice(0, -DRAWING_EXTENSION.length);

/** Whether `path` is `ancestor` or something inside it. */
export const isWithin = (path: string, ancestor: string) =>
  path === ancestor || path.startsWith(`${ancestor}/`);

/** Every node in the tree, in the order shown. */
export const flatten = (nodes: TreeNode[]): TreeNode[] =>
  nodes.flatMap((node) => [node, ...(node.type === "folder" ? flatten(node.children) : [])]);
