// Where code is written: one code block, coloured as you type as its picture
// will be, and with no formatting of any kind.
import { Extension } from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Document } from "@tiptap/extension-document";
import { Text } from "@tiptap/extension-text";
import { UndoRedo } from "@tiptap/extensions";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useState, type CSSProperties } from "react";
import type { Highlighter } from "../shared/highlighter";
import { MAX_CHARACTERS, MAX_LINES, type Language, type SnippetTheme } from "../shared/snippet";
import { loadFonts } from "./note";

/** The coloured pieces of a piece of code. */
type Paint = (code: Node) => Decoration[];

const painting = new PluginKey<{ paint: Paint; decorations: DecorationSet }>("highlight");

/** Colours the code again after every change to it, and whenever it is given other colours. */
const Highlighting = Extension.create({
  name: "highlighting",
  addProseMirrorPlugins: () => [
    new Plugin({
      key: painting,
      state: {
        init: () => ({ paint: (() => []) as Paint, decorations: DecorationSet.empty }),
        apply(transaction, current) {
          const paint: Paint | undefined = transaction.getMeta(painting);
          if (!paint && !transaction.docChanged) return current;
          const next = paint ?? current.paint;
          return { paint: next, decorations: DecorationSet.create(transaction.doc, next(transaction.doc)) };
        },
      },
      props: {
        decorations: (state) => painting.getState(state)!.decorations,
      },
    }),
  ],
});

const paintWith =
  (highlighter: Highlighter, language: Language, theme: SnippetTheme): Paint =>
  (doc) => {
    const code = doc.textContent;
    // Too long to be drawn: colouring it would only hold up the typing.
    if (code.length > MAX_CHARACTERS || code.split("\n").length > MAX_LINES) return [];
    return highlighter
      .lines(code, language, theme)
      .flat()
      .filter(({ content }) => content.trim())
      // 1: inside the code block, where its text starts.
      .map(({ content, offset, color }) =>
        Decoration.inline(1 + offset, 1 + offset + content.length, { style: `color: ${color}` }),
      );
  };

const Code = CodeBlock.extend({
  // None of a code block's usual keys and shortcuts: they lead out to other
  // blocks, and here there are none.
  addKeyboardShortcuts() {
    return {
      Tab: () => this.editor.commands.command(({ tr }) => !!tr.insertText("\t")),
      // The code, rather than the block around it, so that what replaces it is still code.
      "Mod-a": () =>
        this.editor.commands.command(({ tr }) => !!tr.setSelection(TextSelection.create(tr.doc, 1, tr.doc.content.size - 1))),
    };
  },
  addInputRules: () => [],
  addProseMirrorPlugins: () => [],
});

const extensions = [Document.extend({ content: "codeBlock" }), Code, Text, UndoRedo, Highlighting];

const contentOf = (source: string) => ({
  type: "doc",
  content: [{ type: "codeBlock", content: source ? [{ type: "text", text: source }] : [] }],
});

/** Pasted text goes in as it is: never as formatting, nor as more than one block. */
function pasteAsIs(view: EditorView, event: ClipboardEvent): boolean {
  const text = event.clipboardData?.getData("text/plain");
  if (text) view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, "\n")).scrollIntoView());
  return true;
}

interface Props {
  /** The code the editor opens with. */
  source: string;
  language: Language;
  theme: SnippetTheme;
  autoFocus: boolean;
  /** Told the code after each edit. */
  onChange: (source: string) => void;
}

export function CodeEditor({ source, language, theme, autoFocus, onChange }: Props) {
  const [highlighter, setHighlighter] = useState<Highlighter>();

  // The picture's typeface, or near enough. If it can't be had, another does.
  useEffect(() => void loadFonts().catch(() => {}), []);

  // Loaded only now: the grammars are large. Without them the code is still there to write.
  useEffect(() => {
    import("../shared/highlighter")
      .then((module) => module.loadHighlighter())
      .then(setHighlighter, (error) => console.error(error));
  }, []);

  const editor = useEditor({
    extensions,
    content: contentOf(source),
    autofocus: autoFocus ? "end" : false,
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": "Code",
        "aria-multiline": "true",
        spellcheck: "false",
        autocapitalize: "off",
        autocorrect: "off",
      },
      handlePaste: pasteAsIs,
    },
    onUpdate: ({ editor }) => onChange(editor.state.doc.textContent),
  });

  useEffect(() => {
    if (!editor || !highlighter) return;
    editor.view.dispatch(editor.state.tr.setMeta(painting, paintWith(highlighter, language, theme)));
  }, [editor, highlighter, language, theme]);

  const colours = highlighter?.colours(theme);

  return (
    <div
      className="code-editor"
      data-theme={theme}
      data-empty={source === ""}
      style={colours && ({ "--code-card": colours.bg, "--code-text": colours.fg } as CSSProperties)}
      // Escape closes the dialog, and is none of the editor's business.
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
