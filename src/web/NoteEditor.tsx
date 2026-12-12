// Where a Note is written: rich text that looks like the card it becomes, read
// from Markdown and kept as Markdown.
import type { JSONContent } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import type { SnippetTheme } from "../shared/snippet";
import { cardVariables, loadFonts } from "./note";
import { noteExtensions, readMarkdown, writeMarkdown } from "./noteMarkdown";
import { focusToolbar, isToToolbar, NoteToolbar } from "./NoteToolbar";

/** Whether a block would put anything on the card to be seen. Space alone, and the markers around it, don't. */
const shows = (node: JSONContent): boolean =>
  node.type === "horizontalRule" || node.type === "picture" || !!node.text?.trim() || !!node.content?.some(shows);

/** The Markdown of what is in the editor, or "" if its card would be blank. */
function written(editor: Editor): string {
  const content = editor.getJSON();
  return shows(content) ? writeMarkdown(content) : "";
}

/** Pasted text is read as Markdown. Returns whether it was dealt with here. */
function pasteMarkdown(view: EditorView, event: ClipboardEvent): boolean {
  const text = event.clipboardData?.getData("text/plain");
  // Copied from an editor like this one: it is formatted already.
  if (!text || event.clipboardData!.getData("text/html").includes("data-pm-slice")) return false;
  const { $from } = view.state.selection;
  // In code and raw HTML, text is only text.
  if ($from.parent.type.spec.code) return false;

  const nodes = (readMarkdown(text).content ?? []).map((node) => view.state.schema.nodeFromJSON(node));
  const inline = nodes.length === 1 && nodes[0].type.name === "paragraph";
  const inCell = $from.depth > 1 && $from.node(-1).type.spec.tableRole;
  // Not marked as a paste, which would have Tiptap read the literal text again for formatting.
  if (inCell && !inline) view.dispatch(view.state.tr.insertText(text.trim().replace(/\s*\n\s*/g, " ")));
  else {
    const open = inline ? 1 : 0;
    view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(nodes), open, open)).scrollIntoView());
  }
  return true;
}

/** A link is part of the text here: clicking it must not leave the app. */
function keepClosed(_view: EditorView, event: Event) {
  if ((event.target as Element).closest?.("a")) event.preventDefault();
  return false;
}

interface Props {
  /** The Markdown the editor opens with. */
  source: string;
  theme: SnippetTheme;
  autoFocus: boolean;
  /** Told the Note's Markdown after each edit, "" if its card would be blank. An edit that is taken back gives `source` again. */
  onChange: (source: string) => void;
}

export function NoteEditor({ source, theme, autoFocus, onChange }: Props) {
  const [opened] = useState(() => ({ source, content: readMarkdown(source) }));
  const toolbar = useRef<HTMLDivElement>(null);
  /** What the editor itself would write for what it opened with. */
  const unedited = useRef<string>(undefined);

  // The editor is measured and drawn in the card's fonts. If they can't be had, others do.
  useEffect(() => void loadFonts().catch(() => {}), []);

  const editor = useEditor({
    extensions: noteExtensions,
    content: opened.content,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": "Markdown",
        "aria-multiline": "true",
        spellcheck: "false",
        autocapitalize: "off",
        autocorrect: "off",
      },
      handlePaste: pasteMarkdown,
      handleDOMEvents: { click: keepClosed, auxclick: keepClosed },
    },
    onBeforeCreate: () => {
      unedited.current = undefined;
    },
    onUpdate: ({ editor }) => {
      const markdown = written(editor);
      onChange(markdown === unedited.current ? opened.source : markdown);
    },
  });
  if (editor) unedited.current ??= written(editor);

  return (
    <>
      {editor && <NoteToolbar editor={editor} ref={toolbar} />}
      <div
        className="note-editor"
        data-theme={theme}
        style={cardVariables(theme)}
        // Escape closes the dialog. The editor would take it to select the block around the cursor.
        onKeyDownCapture={(event) => {
          if (event.key === "Escape") event.stopPropagation();
          if (isToToolbar(event)) {
            event.preventDefault();
            focusToolbar(toolbar.current!);
          }
        }}
      >
        <EditorContent editor={editor} />
      </div>
    </>
  );
}
