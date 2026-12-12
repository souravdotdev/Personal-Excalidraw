# Personal Excalidraw

A single-user Excalidraw that runs in Docker on one Mac and keeps drawings as real files.

## Language

**Drawing**:
One canvas, saved as one file.
_Avoid_: Scene, board, document

**Folder**:
A named container for **Drawings** and other **Folders**.

**Drawings folder**:
The one folder on the user's Mac that holds everything the app knows about, the one in use now. The user can change it at any time.

**Trash**:
Where deleted **Drawings**, deleted **Folders** and **Pre-edit copies** wait until the user empties it.

**Pre-edit copy**:
A **Drawing** as it was before Claude changed it, kept in the **Trash**. It is not a **Version**.

**Version**:
An earlier state of a **Drawing**, kept automatically in its **History**. Not the same as a **Pre-edit copy**, which stays in the **Trash**.
_Avoid_: Snapshot, revision, backup

**History**:
All kept **Versions** of the **Drawings** in one **Drawings folder**.

**Quick switcher**:
The Cmd+P dialog (also opened from the sidebar) for opening a **Drawing**, found by its name or by the words inside it.
_Avoid_: Command palette, search dialog

**Export**:
An SVG or PNG file of a **Drawing**, written beside it ("Name.excalidraw.svg") only when the user asks. The app never changes it afterwards.

**Snippet**:
A piece of highlighted code, or a **Note**, shown in a **Drawing** as a picture that keeps what it was made from, so it can be edited again and saved in the **Snippets panel** to reuse.

**Note**:
A **Snippet** of short Markdown text (a definition, a comparison), drawn as a card.
_Avoid_: Card, sticky

**Snippets panel**:
The panel next to Icons that keeps the user's saved **Snippets**, to insert again. Inserting puts a copy in the **Drawing**; changing a saved **Snippet** never changes those copies.

**Icon**:
A ready-made logo or symbol the user inserts into a **Drawing**.

**Library**:
The user's own saved, reusable shapes.
