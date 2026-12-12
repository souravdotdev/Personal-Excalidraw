// The buttons above a Note, for formatting it without knowing Markdown.
import { Selection, type Transaction } from "@tiptap/pm/state";
import type { ChainedCommands, Editor } from "@tiptap/react";
import type { ReactNode } from "react";
import {
  BulletListGlyph,
  CodeBlockGlyph,
  DividerGlyph,
  NumberedListGlyph,
  QuoteGlyph,
  TaskListGlyph,
} from "./glyphs";

interface Tool {
  name: string;
  /** What the button shows; `name` is what it is called. */
  face: ReactNode;
  run: (chain: ChainedCommands) => ChainedCommands;
}

const heading = (level: 1 | 2 | 3): Tool => ({
  name: `Heading ${level}`,
  face: `H${level}`,
  run: (chain) => chain.toggleHeading({ level }),
});

const collapse = (tr: Transaction) => {
  tr.setSelection(Selection.near(tr.selection.$to, -1));
  return true;
};

const GROUPS: Tool[][] = [
  [heading(1), heading(2), heading(3)],
  [
    { name: "Bold", face: <b>B</b>, run: (chain) => chain.toggleBold() },
    { name: "Italic", face: <i>I</i>, run: (chain) => chain.toggleItalic() },
    { name: "Strikethrough", face: <s>S</s>, run: (chain) => chain.toggleStrike() },
    { name: "Inline code", face: "</>", run: (chain) => chain.toggleCode() },
  ],
  [
    { name: "Bulleted list", face: <BulletListGlyph />, run: (chain) => chain.toggleBulletList() },
    { name: "Numbered list", face: <NumberedListGlyph />, run: (chain) => chain.toggleOrderedList() },
    { name: "Task list", face: <TaskListGlyph />, run: (chain) => chain.toggleTaskList() },
  ],
  [
    { name: "Quote", face: <QuoteGlyph />, run: (chain) => chain.toggleBlockquote() },
    { name: "Code block", face: <CodeBlockGlyph />, run: (chain) => chain.toggleCodeBlock() },
    // Beside what is selected, not over it.
    {
      name: "Divider",
      face: <DividerGlyph />,
      run: (chain) => chain.command(({ tr }) => collapse(tr)).setHorizontalRule(),
    },
  ],
];

export function NoteToolbar({ editor }: { editor: Editor }) {
  return (
    <div className="note-toolbar" role="toolbar" aria-label="Formatting">
      {GROUPS.map((tools, index) => (
        <div key={index} role="group">
          {tools.map(({ name, face, run }) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              title={name}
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
