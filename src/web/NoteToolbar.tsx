// The buttons above a Note, for formatting it without knowing Markdown.
import { Selection, type Transaction } from "@tiptap/pm/state";
import { useEditorState, type ChainedCommands, type Editor } from "@tiptap/react";
import type { ReactNode } from "react";
import {
  AddColumnGlyph,
  AddRowGlyph,
  BulletListGlyph,
  CodeBlockGlyph,
  DeleteColumnGlyph,
  DeleteRowGlyph,
  DeleteTableGlyph,
  DividerGlyph,
  NumberedListGlyph,
  QuoteGlyph,
  TableGlyph,
  TaskListGlyph,
} from "./glyphs";

interface Tool {
  name: string;
  /** What the button shows; `name` is what it is called. */
  face: ReactNode;
  run: (chain: ChainedCommands) => ChainedCommands;
  /** A block, which a table's cell can't hold: a cell of a Markdown table is one line. */
  block?: boolean;
  /** Where else it can't be used. */
  unavailable?: (editor: Editor) => boolean;
}

const heading = (level: 1 | 2 | 3): Tool => ({
  name: `Heading ${level}`,
  face: `H${level}`,
  block: true,
  run: (chain) => chain.toggleHeading({ level }),
});

/** Puts a block beside what is selected, not over it. */
const beside = (chain: ChainedCommands) =>
  chain.command(({ tr }: { tr: Transaction }) => {
    tr.setSelection(Selection.near(tr.selection.$to, -1));
    return true;
  });

const GROUPS: Tool[][] = [
  [heading(1), heading(2), heading(3)],
  [
    { name: "Bold", face: <b>B</b>, run: (chain) => chain.toggleBold() },
    { name: "Italic", face: <i>I</i>, run: (chain) => chain.toggleItalic() },
    { name: "Strikethrough", face: <s>S</s>, run: (chain) => chain.toggleStrike() },
    { name: "Inline code", face: "</>", run: (chain) => chain.toggleCode() },
  ],
  [
    { name: "Bulleted list", face: <BulletListGlyph />, block: true, run: (chain) => chain.toggleBulletList() },
    { name: "Numbered list", face: <NumberedListGlyph />, block: true, run: (chain) => chain.toggleOrderedList() },
    { name: "Task list", face: <TaskListGlyph />, block: true, run: (chain) => chain.toggleTaskList() },
  ],
  [
    { name: "Quote", face: <QuoteGlyph />, block: true, run: (chain) => chain.toggleBlockquote() },
    { name: "Code block", face: <CodeBlockGlyph />, block: true, run: (chain) => chain.toggleCodeBlock() },
    {
      name: "Table",
      face: <TableGlyph />,
      block: true,
      run: (chain) => beside(chain).insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    },
    { name: "Divider", face: <DividerGlyph />, block: true, run: (chain) => beside(chain).setHorizontalRule() },
  ],
];

/** Shown only while the cursor is in a table. */
const TABLE_TOOLS: Tool[] = [
  // Below and to the right: nothing can come before the header row.
  { name: "Add row below", face: <AddRowGlyph />, run: (chain) => chain.addRowAfter() },
  { name: "Add column to the right", face: <AddColumnGlyph />, run: (chain) => chain.addColumnAfter() },
  {
    name: "Delete row",
    face: <DeleteRowGlyph />,
    run: (chain) => chain.deleteRow(),
    // A Markdown table can't be without its header row.
    unavailable: (editor) => editor.isActive("tableHeader"),
  },
  { name: "Delete column", face: <DeleteColumnGlyph />, run: (chain) => chain.deleteColumn() },
  { name: "Delete table", face: <DeleteTableGlyph />, run: (chain) => chain.deleteTable() },
];

export function NoteToolbar({ editor }: { editor: Editor }) {
  const { inTable, disabled } = useEditorState({
    editor,
    selector: ({ editor }) => {
      const inTable = editor.isActive("table");
      const off = [...GROUPS.flat(), ...TABLE_TOOLS].filter(
        (tool) => (tool.block && inTable) || tool.unavailable?.(editor),
      );
      return { inTable, disabled: off.map((tool) => tool.name) };
    },
  });

  return (
    <div className="note-toolbar" role="toolbar" aria-label="Formatting">
      {(inTable ? [...GROUPS, TABLE_TOOLS] : GROUPS).map((tools, index) => (
        <div key={index} role="group">
          {tools.map(({ name, face, run }) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              title={name}
              disabled={disabled.includes(name)}
              // The cursor stays where it is.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => run(editor.chain().focus()).run()}
            >
              {face}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
