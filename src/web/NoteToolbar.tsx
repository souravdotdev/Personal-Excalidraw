// The buttons above a Note, for formatting it without knowing Markdown.
import { Selection, type Transaction } from "@tiptap/pm/state";
import { useEditorState, type ChainedCommands, type Editor } from "@tiptap/react";
import { useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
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
  /** Whether it applies where the cursor is. Left out by what isn't turned on and off. */
  applies?: (editor: Editor) => boolean;
  /** A block, which a table's cell can't hold: a cell of a Markdown table is one line. */
  block?: boolean;
  /** Where it works though Tiptap's `can()` says it wouldn't, as it does of what it has to lift out first. */
  usableAnyway?: (editor: Editor) => boolean;
  /** Where else it can't be used. */
  unavailable?: (editor: Editor) => boolean;
  /** Done once it has run. */
  after?: (editor: Editor) => void;
}

const isOn = (name: string) => (editor: Editor) => editor.isActive(name);

const heading = (level: 1 | 2 | 3): Tool => ({
  name: `Heading ${level}`,
  face: `H${level}`,
  block: true,
  applies: (editor) => editor.isActive("heading", { level }),
  usableAnyway: isOn("taskItem"),
  run: (chain) => chain.toggleHeading({ level }),
});

/** The kind of list the cursor is in, the innermost if they are nested. */
function listAt(editor: Editor): string | undefined {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const { name } = $from.node(depth).type;
    if (name === "bulletList" || name === "orderedList" || name === "taskList") return name;
  }
}

const inList = (kind: string) => (editor: Editor) => listAt(editor) === kind;

/** Puts a block beside what is selected, not over it. */
const beside = (chain: ChainedCommands) =>
  chain.command(({ tr }: { tr: Transaction }) => {
    tr.setSelection(Selection.near(tr.selection.$to, -1));
    return true;
  });

/**
 * Puts the browser's caret where the editor's cursor already is. Chrome goes on
 * typing above a rule that was put in before an empty line's cursor otherwise.
 */
function placeCaret({ view }: Editor) {
  view.focus();
  const caret = getSelection();
  const { anchorNode, anchorOffset } = caret ?? {};
  if (!view.state.selection.empty || !anchorNode) return;
  caret!.removeAllRanges();
  caret!.collapse(anchorNode, anchorOffset);
}

const GROUPS: Tool[][] = [
  [heading(1), heading(2), heading(3)],
  [
    { name: "Bold", applies: isOn("bold"), face: <b>B</b>, run: (chain) => chain.toggleBold() },
    { name: "Italic", applies: isOn("italic"), face: <i>I</i>, run: (chain) => chain.toggleItalic() },
    { name: "Strikethrough", applies: isOn("strike"), face: <s>S</s>, run: (chain) => chain.toggleStrike() },
    { name: "Inline code", applies: isOn("code"), face: "</>", run: (chain) => chain.toggleCode() },
  ],
  [
    {
      name: "Bulleted list",
      applies: inList("bulletList"),
      face: <BulletListGlyph />,
      block: true,
      run: (chain) => chain.toggleBulletList(),
    },
    {
      name: "Numbered list",
      applies: inList("orderedList"),
      face: <NumberedListGlyph />,
      block: true,
      run: (chain) => chain.toggleOrderedList(),
    },
    {
      name: "Task list",
      applies: inList("taskList"),
      face: <TaskListGlyph />,
      block: true,
      run: (chain) => chain.toggleTaskList(),
      usableAnyway: (editor) => !listAt(editor) && (editor.isActive("heading") || editor.isActive("codeBlock")),
    },
  ],
  [
    {
      name: "Quote",
      applies: isOn("blockquote"),
      face: <QuoteGlyph />,
      block: true,
      run: (chain) => chain.toggleBlockquote(),
    },
    {
      name: "Code block",
      applies: isOn("codeBlock"),
      face: <CodeBlockGlyph />,
      block: true,
      run: (chain) => chain.toggleCodeBlock(),
      usableAnyway: isOn("taskItem"),
    },
    {
      name: "Table",
      applies: isOn("table"),
      face: <TableGlyph />,
      block: true,
      run: (chain) => beside(chain).insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    },
    {
      name: "Divider",
      face: <DividerGlyph />,
      block: true,
      run: (chain) => beside(chain).setHorizontalRule(),
      after: placeCaret,
    },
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

/** From the text to the toolbar, as editors commonly do it: Tab is taken by lists and tables. */
export const isToToolbar = (event: KeyboardEvent) => event.altKey && event.key === "F10";

/** Puts the focus on the toolbar's one stop for Tab. */
export const focusToolbar = (toolbar: HTMLElement) =>
  toolbar.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();

/** Where the arrow keys take the focus among `count` buttons, from the one at `index`. */
const MOVES: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index + count - 1) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** The arrow keys move among the buttons, so that Tab passes the whole toolbar at once. */
function move(event: KeyboardEvent<HTMLDivElement>) {
  const to = MOVES[event.key];
  if (!to || event.altKey || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  buttons[to(buttons.indexOf(event.target as HTMLButtonElement), buttons.length)].focus();
}

export function NoteToolbar({ editor, ref }: { editor: Editor; ref: Ref<HTMLDivElement> }) {
  /** The button last focused, where Tab comes back to. */
  const [last, setLast] = useState<string>();
  const { inTable, pressed, disabled } = useEditorState({
    editor,
    selector: ({ editor }) => {
      const inTable = editor.isActive("table");
      const tools = [...GROUPS.flat(), ...(inTable ? TABLE_TOOLS : [])];
      const off = tools.filter(
        (tool) =>
          (tool.block && inTable) ||
          tool.unavailable?.(editor) ||
          !(tool.run(editor.can().chain()).run() || tool.usableAnyway?.(editor)),
      );
      return {
        inTable,
        pressed: tools.filter((tool) => tool.applies?.(editor)).map((tool) => tool.name),
        disabled: off.map((tool) => tool.name),
      };
    },
  });

  const groups = inTable ? [...GROUPS, TABLE_TOOLS] : GROUPS;
  const usable = groups.flat().filter((tool) => !disabled.includes(tool.name));
  const tabStop = (usable.find((tool) => tool.name === last) ?? usable[0])?.name;

  return (
    <div
      ref={ref}
      className="note-toolbar"
      role="toolbar"
      aria-label="Formatting"
      aria-keyshortcuts="Alt+F10"
      onKeyDown={move}
    >
      {groups.map((tools, index) => (
        <div key={index} role="group">
          {tools.map(({ name, face, run, applies, after }) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              title={name}
              aria-pressed={applies && pressed.includes(name)}
              disabled={disabled.includes(name)}
              tabIndex={name === tabStop ? 0 : -1}
              onFocus={() => setLast(name)}
              // The cursor stays where it is.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                run(editor.chain().focus()).run();
                after?.(editor);
              }}
            >
              {face}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
