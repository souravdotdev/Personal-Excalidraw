# Personal Excalidraw

Excalidraw that runs in Docker on your Mac and keeps your drawings as ordinary
`.excalidraw` files in a folder you choose, from the app or when you start it.

## Start

You need [OrbStack](https://orbstack.dev/) or [Docker Desktop](https://www.docker.com/products/docker-desktop/), running.

```sh
./start.sh
```

The first run asks you to choose the folder to start with. It then builds the app,
starts it and opens <http://localhost:3777> in your browser. The first build takes
a few minutes.

Keep the drawings folder **out of iCloud Drive**. iCloud can remove local copies
of files to save space and can create sync conflicts. If "Desktop & Documents
Folders" is turned on in your iCloud settings, avoid those two folders as well.

Later runs reuse your choice. The app also comes back by itself when Docker
restarts, unless you stopped it.

| To | Run |
| --- | --- |
| Start, or apply an update | `./start.sh` |
| Apply an update without opening a browser tab | `./start.sh --no-open` |
| Choose the folder to start with | `./start.sh --choose-folder` |
| Stop | `docker compose down` |

Use `--no-open` if you have [installed the app](#desktop-app): only the tab or window
opened last can edit, so a new browser tab would make the app window view-only. It can
be combined with `--choose-folder`, in either order.

The chosen path is stored in `.env`, which git ignores. To use another port, add
a line such as `APP_PORT=4000` to that file and run `./start.sh` again. Plain
`docker compose up -d` works too, with no changes to `.env`.

## Desktop app

Chrome can install the app as a desktop app called **CalidrawX**, with its own icon
and a window without tabs or an address bar. It shows the same drawings as a browser
tab. The app itself sends nothing outside your Mac when you install it, but if Chrome
Sync is on, Chrome may save the installed app's name and address to your Google account.

1. Open <http://localhost:3777> in Chrome and choose **⋮ > Cast, save, and share >
   Install CalidrawX…** (or the install button in the address bar). CalidrawX is then
   in Spotlight and among your other apps, and you can keep it in the Dock.
2. To have it ready when you log in, let OrbStack start at login: turn that on in
   OrbStack's settings, or run this once:

   ```sh
   orbctl config set app.start_at_login true
   ```

   The app comes back with OrbStack, unless you stopped it with
   `docker compose down`; then run `./start.sh` again.

Once it is installed, apply updates with `./start.sh --no-open` (see the commands above).
If CalidrawX is open, then reload its window with **Cmd+R**: until you do, it keeps
running the old version.

The installed app belongs to the address it was installed from, port included. If
you change `APP_PORT`, remove CalidrawX and install it again from the new address.

The icon is the Excalidraw mark from [Devicon](https://devicon.dev/) (MIT), recoloured.

## Choosing the drawings folder in the app

The button above the file tree shows the folder your drawings are in. Press it to
open "Choose drawings folder": move through the folders (the breadcrumb and **Up**
go back), make one with **New folder**, and press **Use this folder**. The switch
is immediate, with no restart: the tree, the trash, your library, Claude's tools
and every open tab follow, and the folder's own drawing (or the one you had open
there last) opens. If the drawing you have open can't be saved first, the switch
is refused and nothing changes. Hidden folders (names starting with a dot) aren't
listed, and the button isn't there in a view-only tab.

The app remembers your choice, also after a restart, in a small settings file
kept in a Docker volume, outside your drawings. `./start.sh` only decides the
folder used when nothing has been chosen in the app yet, or when the chosen folder
has gone (the app then says so and uses the starting folder). Choosing a different
folder doesn't move or delete anything in the old one.

If the folder is renamed, moved or deleted while the app runs, the app says which
folder is gone. Put it back, or press the folder button: the dialog then starts at
the nearest folder above it that is still there.

**What the app can see.** To let you browse, Docker gives the app your whole home
folder, read and write, at the same path as on your Mac. The app lists only folder
names there and reads and writes drawings only in the folder in use, but it could
reach any folder you choose in your home. To allow less, add a line such as
`HOME_DIR=/Users/you/Documents` to `.env` and run `./start.sh` again: the app then
sees only that folder. The folder you start with has to be inside it. See
[docs/adr/0004-the-app-can-see-the-home-folder.md](docs/adr/0004-the-app-can-see-the-home-folder.md).
Choosing your home folder itself makes the app list everything in it, which is
slow if it holds a lot.

## Dark and light

Everything is dark: each drawing opens on a dark canvas, and new code snippets and
notes start as dark cards. The switch in the editor's menu (or **Shift+Option+D**)
makes the canvas light until you open another drawing or reload, and the History
preview follows it. This changes only how drawings are shown, not their files.
Files written by **Export to folder** keep a light background, so that they read on
any page.

## Finding a drawing

Press **Cmd+P** (**Ctrl+P** elsewhere), or the magnifying glass at the top of the
sidebar, to open the quick switcher. Type part of a drawing's name (small typos
and skipped letters are forgiven) or words written inside it. Every word you type
has to match, so more words narrow the list. Drawings whose name matches come
first; the rest show the line of text that matched. Each result shows its folder.
Use the arrow keys and **Enter** to open one, or **Escape** to close without
changing anything. The drawing you have open is saved first.

The search looks only at real drawings in the folder in use: not the trash, the
app's hidden data, or exported `.excalidraw.svg` / `.excalidraw.png` files. It
notices drawings added or changed outside the app, and follows a switch of
folder. Cmd+P never prints the page, and typing in the switcher never changes the
drawing. It works in a view-only tab too, since that can open drawings.

## Moving drawings and folders

Drag a drawing or a folder onto a folder in the sidebar to move it there, or onto
an empty part of the tree to move it to the top level. The folder it would
go into is highlighted while you drag. A folder can't go into itself or into a
folder inside it, and a move never overwrites a drawing of the same name: it
fails, says why and changes nothing. You can drag the drawing you have open; it
stays open in its new place. **Move**, in the "…" menu, does the same without
dragging. Dragging is off in a view-only tab.

## Duplicating a drawing

**Duplicate**, in a drawing's menu in the sidebar (the "…" button), makes a full
copy next to it, images included, called "Name copy" ("Name copy 2" and so on if
that name is taken; nothing is ever overwritten). If it's the drawing you have
open, it is saved first, so the copy has what you see. Folders can't be duplicated.

## Not losing work

Only one tab edits at a time: the one you opened last. The others are view-only
until you press **Use here**.

If a drawing changes on disk while you have unsaved edits, your version is saved
next to it as "Name (conflict …)" and the version from disk is opened.

If a drawing can't be saved at all, you can download your version or discard
the changes.

## History

The app keeps earlier versions of your drawings by itself: one a couple of
minutes after you stop editing, at least every ten minutes while you keep going,
straight after a rename, move, delete or restore, and when you switch folders or
the app stops. Press **History** at the top right of the editor to see the open
drawing's versions, newest first, with their date and time, and preview one.
Previewing never changes the drawing. A view-only tab can look but not restore.

**Restore** puts the selected version back into the open drawing; one Cmd+Z
undoes it. What the drawing showed before is kept as a version first, so a
restore never loses anything. **Restore as copy** makes a new drawing,
"Name (restored <date>)", beside the original and opens it, leaving the
original as it is.

The history is a private git repository in `.excalidraw-app/history.git`, inside
your drawings folder. It holds only drawings (no exports, other files or app
data), and if your drawings folder is inside a git repository of your own, that
repository gets no commits and ignores the app's hidden folder. If the history
can't be kept, a notice says so and your drawings are still saved. The app packs
the history tightly every hundred versions or so; if it still grows past about
half a gigabyte, a notice offers **Tidy history**, which makes it as small as it
can be and keeps every version. See
[docs/adr/0005-history-is-a-private-git-repository.md](docs/adr/0005-history-is-a-private-git-repository.md).

## Exporting to SVG or PNG

**Export to folder**, in a drawing's menu in the sidebar or in the editor's
menu, writes SVG and/or PNG files beside the drawing: `Plan.excalidraw` gets
`Plan.excalidraw.svg` and `Plan.excalidraw.png`, ready to link from a README.
The open drawing is saved first. You choose the formats, the PNG's scale
(2× by default), and whether to embed the drawing in the files, so that
dropping one back onto the app opens it as a drawing. The background is light.
When it's done, the dialog lists the files it wrote and their sizes. A view-only
tab can't export.

Nothing is exported unless you ask. The app asks before replacing an earlier
export, and a failed export leaves existing files alone. After that, exports are
ordinary files: renaming, moving or deleting the drawing leaves them where they
are.

## Code snippets

**Code snippet**, in the editor's menu (top left), adds highlighted code to the
drawing as a clean card. Pick the language from the list (27 of them, from Bash
to YAML, or plain text) and a dark (the default) or light style. You write the
code highlighted as you type, in the card's colours; what you type or paste is
exactly the code, Tab indents, and long lines scroll. Indentation and spacing are
kept (a tab is four columns), lines longer than 120 characters wrap on the card,
and a snippet holds up to 1,000 lines. The card is a picture with its font (JetBrains Mono) inside it, so it looks
the same on every machine and in exports, and you move, resize, copy, delete and
undo it like any picture. Its code is kept in the drawing.

Select a snippet and press **Edit** above it, or double-click it, to change it.
Applying replaces it where it is, at its size, as one undo step. Double-clicking
an ordinary picture still crops it. A view-only tab can't add or edit snippets.

## Notes

**Note**, in the editor's menu, adds a short note as a clean card: headings, bold, italic, bullet, numbered and task lists,
inline code, code blocks, block quotes, tables and dividers, wrapped at a reading
width, on a dark card (or a light one) that keeps those colours whether the
canvas is light or dark, as code snippets do. You write it as rich text, in an editor
that looks like the card. Markdown typing shortcuts work (`# `, `- `, `1. `,
`[ ] `, `> `), as do Cmd+B and Cmd+I, and Tab and Shift+Tab nest list items.
Pasted Markdown turns into formatted text.

A toolbar above the text does the same without any Markdown: headings (1 to 3),
bold, italic, strikethrough, inline code, bulleted, numbered and task lists,
quote, code block, table and divider. It shows which of them apply where the
cursor is, and greys out what can't be used there. In a table it also adds a row
below or a column to the right, and deletes a row, a column or the table. The
header row stays, as a Markdown table needs one, and a cell holds one line. From
the keyboard, Alt+F10 goes from the text to the toolbar, and the arrow keys move
along it.

A note is kept as Markdown, in the drawing. Applying one you didn't change leaves
it exactly as it was; after an edit its Markdown may be laid out differently (a
table padded, `*` bullets written as `-`), but says the same. Raw HTML is shown as
the text you typed and does nothing. Select a note and press **Edit**, or
double-click it, to change it; applying is one undo step. A note is a picture with
its fonts inside it, so it looks the same on every machine and in exports.

The fonts are Nunito (headings and text) and JetBrains Mono (code),
both under the SIL Open Font License 1.1. A note carries them for Latin
(accented letters included), Cyrillic and, in code, Greek; code snippets carry
Latin only. Other characters (arrows, box drawing, most maths
symbols, Chinese, Japanese, Korean, emoji) are drawn in whatever font the
viewer's machine has, so they can look different elsewhere. Their licences are in
[assets/fonts](assets/fonts) and are served beside the fonts at
`/fonts/note/`.

## The Snippets panel

**Snippets**, next to **Icons** at the top right, keeps the code snippets and
notes you reuse. Write a new one there (**New code snippet**, **New note**), or
select one in a drawing and press **Save to Snippets** above it. Each shows its
picture and its name; the search box finds them by name and by what they say.
One click inserts a copy into the drawing. The **…** menu edits, renames or
deletes one (deleting asks first). Editing a saved snippet never changes the
copies already in drawings.

Each saved snippet is one small JSON file in `.excalidraw-app/snippets/` inside
the drawings folder, so it survives restarts and each drawings folder has its
own. The panel isn't offered in a view-only tab.

## Shapes and your library

The system design and wireframe shapes come from MIT-licensed community
libraries. Their authors and the licence are listed in
[assets/libraries/ATTRIBUTION.md](assets/libraries/ATTRIBUTION.md).

Your own Excalidraw library is saved in your drawings folder, as
`.excalidraw-app/library.excalidrawlib`.

## Symbols

For the parts of a diagram that aren't a brand, such as an API, a user, a
webhook, a function or an AI model, the Icons panel has a **Symbols** category:
the outline icons of [Tabler Icons](https://tabler.io/icons) (MIT). They are built
into the app, so they work offline. Tabler's filled variants and brand logos are
left out; brands are under **Tech logos**. Symbols turn up in ordinary searches
too, after a logo or shape that matches as well, and a few shorthands such as
"llm", "fn" and "db" find one.

## Common icons

Before you type anything, the Icons panel starts with about a hundred common
ones: languages, frameworks, databases, infrastructure, cloud, AI, concept
symbols and shapes. Everything else follows. **Tech logos** and **Symbols** start
with their own part of the list; searches and the other categories are not
affected.

The list is [src/server/common-icons.ts](src/server/common-icons.ts). Edit it to
match what you draw: add, remove or reorder ids, then rebuild with `./start.sh`.
An icon's id is in the answer to
`http://localhost:3777/api/icons/search?q=redis`. An id that no set has is
skipped.

## Icon names

A logo, symbol or cloud icon from the Icons panel is added with its name under it ("PostgreSQL",
"AWS"), in Excalidraw's hand-drawn font. The two are grouped, so they move together;
ungroup them to keep only the picture.

## Icons from Iconify

When no built-in icon or shape matches a search, the app looks on
[Iconify](https://iconify.design/) and shows each result's licence. Icons you use
are saved in your drawings folder, in `.excalidraw-app/icons/`, so they work
offline afterwards.

Iconify is the only outside service the running app contacts. Only the app's
server contacts it, and sends it only search words and icon ids.

## Connect Claude

Claude Code and Claude Desktop can list your drawings, read what's in them,
draw a new one, change an existing one (add, change and remove elements) and
take a picture of a drawing to check how it looks, using your existing Claude
plan. They can't delete, move or rename anything. A new drawing never replaces
one: asking for a path that is taken fails.
The app has to be running, and open in a browser tab or the CalidrawX window: that
tab or window does the drawing. Without one, Claude is told to ask you to open the
app. If Claude can't reach it (for example because the browser has put it to
sleep), bring the tab or window to the front. Claude doesn't switch drawings while
you're drawing or typing; it is told to try again in a moment. `./start.sh` prints
these instructions with the right values for your Mac.

### Claude Code

Run this once:

```sh
claude mcp add --transport http --scope user excalidraw http://localhost:3777/mcp
```

`claude mcp list` should then show `excalidraw` as connected. If you change the
port, run `claude mcp remove --scope user excalidraw` and add it again.

### Claude Desktop

1. Open **Settings > Developer > Edit Config**. This opens
   `~/Library/Application Support/Claude/claude_desktop_config.json`.
2. Add the `excalidraw` server. If the file already has an `mcpServers` entry,
   add `excalidraw` inside it.

   ```json
   {
     "mcpServers": {
       "excalidraw": {
         "command": "/usr/local/bin/docker",
         "args": ["exec", "-i", "personal-excalidraw", "node", "/app/dist/mcp-stdio.js"]
       }
     }
   }
   ```

   `command` must be Docker's full path. If yours differs, use what
   `which docker` prints.
3. Quit Claude Desktop and open it again.

Then ask either one something like "What drawings do I have?", "Explain my
auth flow diagram" or "Draw the login flow as a new drawing in Work".

### Claude and icons

Claude uses the same icons you do, so its architecture diagrams carry the same
logos. It has a `search_icons` tool, which gives exactly what the Icons panel
gives for the same words (built-in logos and shapes first, then Iconify; add a
`category` such as `tech`, `symbols`, `gcp`, `aws`, `azure`, `system-design` or `wireframe` to
narrow it, `offset` for more). Each result has an `id`, for example
`logos:kubernetes`. Claude places one with an element in `create_drawing` or
`edit_drawing`:

```json
{ "id": "k8s", "type": "icon", "icon": "logos:kubernetes", "x": 100, "y": 400, "width": 90, "label": "Cluster" }
```

- `x` and `y` are the top left corner. Give `width`, `height`, both or neither;
  one alone keeps the icon's proportions, neither gives about 80 px high.
- Logos, symbols and cloud icons are written with their name under them, in Excalidraw's
  hand-drawn font ("PostgreSQL", "AWS"), like the ones you insert yourself. `label`
  gives other words, and `"label": ""` leaves the name out. The name is a separate
  text element, grouped with the icon, that moves and is removed with it when
  Claude updates or removes the icon. Sets of shapes only get words if `label` is given.
- Arrows connect to a placed logo like to any shape: `{ "type": "arrow", "start": { "id":
  "k8s" }, "end": { "id": "db" } }`, in the same call or a later edit.
- Results whose `kind` is `elements` (the hand-drawn system design and wireframe
  shapes) are placed at their natural size, so `width` and `height` are refused, and
  arrows can't attach to them.
- An id that doesn't exist changes nothing, and Claude is told to use `search_icons`.

## Getting back from a Claude edit

A change from Claude appears in the open tab at once and is saved. Two ways back:

- **Undo.** One Cmd+Z reverses one edit. This lasts only while the drawing stays
  open: switching to another drawing, reloading the page or closing the tab
  forgets it.
- **The pre-edit copy.** Before every edit, your unsaved changes are saved and a
  copy of the drawing as it was goes to the trash (open Trash in the sidebar;
  it is marked "as it was before Claude's edit"). If the copy can't be made,
  the edit is refused. Restoring it never overwrites the current drawing: it
  comes back beside it as "Name (restored)". This is the way back once undo is
  gone.

Several edits in a row make one copy: if the drawing is unchanged since Claude's
last edit and that was under 10 minutes ago, no new copy is made. Anything you
change in between, or a longer pause, brings a new copy. The copies stay in the
trash until you empty it. Claude doesn't edit while you're in the middle of
drawing or typing, and an edit naming an element that isn't in the drawing
changes nothing.

## AWS and Azure icons

These two sets are not part of this repository. The build downloads them from the
official [AWS](https://aws.amazon.com/architecture/icons/) and
[Azure](https://learn.microsoft.com/en-us/azure/architecture/icons/) pages and
checks each archive against a known checksum.

By building the app you accept their terms, which belong to Amazon and Microsoft:

- AWS allows customers and partners to use its icons to create architecture
  diagrams, and in materials such as whitepapers, presentations and posters.
- Microsoft permits the Azure icons in architectural diagrams, training
  materials and documentation only, and reserves all other rights. Don't crop,
  flip, rotate or reshape them, or use them to represent your own product.

**Don't push the built image to a registry** or otherwise share it: that would
redistribute the icons.

If a download fails, the build prints a warning and the app works without that
set. The result is cached, so to try again run:

```sh
docker compose build --no-cache
./start.sh
```

## Development

```sh
npm ci
npx playwright install --only-shell chromium   # once
npm test                                       # typecheck and end-to-end tests
```

The tests need Docker, and an internet connection to download the AWS and Azure
icons. They use their own containers, ports and temporary folders, so they don't
touch your drawings.
