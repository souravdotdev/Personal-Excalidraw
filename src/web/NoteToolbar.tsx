// The buttons above a Note, for formatting it without knowing Markdown.
import type { ChainedCommands, Editor } from "@tiptap/react";
import type { ReactNode } from "react";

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

const GROUPS: Tool[][] = [
  [heading(1), heading(2), heading(3)],
  [
    { name: "Bold", face: <b>B</b>, run: (chain) => chain.toggleBold() },
    { name: "Italic", face: <i>I</i>, run: (chain) => chain.toggleItalic() },
    { name: "Strikethrough", face: <s>S</s>, run: (chain) => chain.toggleStrike() },
    { name: "Inline code", face: "</>", run: (chain) => chain.toggleCode() },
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
