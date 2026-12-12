// Small line glyphs for the sidebar and the Note toolbar. (Not "icons": in this app an Icon is a logo
// or symbol the user inserts into a drawing.)
import type { ReactNode } from "react";

function Glyph({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** A window with its left panel marked, for showing and hiding the sidebar. */
export const SidebarGlyph = () => (
  <Glyph>
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <path d="M6 3v10" />
  </Glyph>
);

/** A magnifying glass, for finding drawings. */
export const SearchGlyph = () => (
  <Glyph>
    <circle cx="7" cy="7" r="4.25" />
    <path d="m10.25 10.25 3.25 3.25" />
  </Glyph>
);

export const PlusGlyph = () => (
  <Glyph>
    <path d="M8 3.5v9M3.5 8h9" />
  </Glyph>
);

export const FolderPlusGlyph = () => (
  <Glyph>
    <path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h2.3l1.4 1.5h5.3A1.5 1.5 0 0 1 14 7v4.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
    <path d="M8 7.6v3M6.5 9.1h3" />
  </Glyph>
);

export const FolderGlyph = () => (
  <Glyph>
    <path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h2.3l1.4 1.5h5.3A1.5 1.5 0 0 1 14 7v4.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
  </Glyph>
);

export const DrawingGlyph = () => (
  <Glyph>
    <path d="M4 2.5h5l3 3v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z" />
    <path d="M9 2.5v3h3" />
  </Glyph>
);

export const ChevronGlyph = () => (
  <Glyph size={12}>
    <path d="M5.5 3.5 10 8l-4.5 4.5" />
  </Glyph>
);

export const DotsGlyph = () => (
  <svg className="glyph" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="3.5" cy="8" r="1.2" />
    <circle cx="8" cy="8" r="1.2" />
    <circle cx="12.5" cy="8" r="1.2" />
  </svg>
);

export const TrashGlyph = () => (
  <Glyph>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8" />
  </Glyph>
);

/** A clock with an arrow going back round it, for the history. */
export const HistoryGlyph = () => (
  <Glyph>
    <path d="M2.8 8a5.2 5.2 0 1 0 1.5-3.7M2.8 2.8v2.5h2.5" />
    <path d="M8 5.2V8l2 1.3" />
  </Glyph>
);

export const UpGlyph = () => (
  <Glyph>
    <path d="M8 13V3.5M4 7l4-4 4 4" />
  </Glyph>
);

/** Two chevrons, for a button that opens a choice. */
export const UpDownGlyph = () => (
  <Glyph size={12}>
    <path d="m4.5 6.5 3.5-3.5 3.5 3.5M4.5 9.5 8 13l3.5-3.5" />
  </Glyph>
);

export const BulletListGlyph = () => (
  <Glyph>
    <path d="M6.5 4h7M6.5 8h7M6.5 12h7M3 4h.01M3 8h.01M3 12h.01" />
  </Glyph>
);

export const NumberedListGlyph = () => (
  <Glyph>
    <path d="M7 4h6.5M7 8h6.5M7 12h6.5M2.5 3.3 3.5 2.8v3M2.4 10.3c.2-1 2-1 2 0 0 .6-.8 1.2-2 2.5h2.1" />
  </Glyph>
);

export const TaskListGlyph = () => (
  <Glyph>
    <path d="m2.5 4 1 1 2-2.2M2.5 11.5h3v-3h-3zM8 4h5.5M8 10h5.5" />
  </Glyph>
);

export const QuoteGlyph = () => (
  <Glyph>
    <path d="M3 3v10M6.5 5h7M6.5 8h7M6.5 11h4.5" />
  </Glyph>
);

export const CodeBlockGlyph = () => (
  <Glyph>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
    <path d="M6 6 4.5 8 6 10M10 6l1.5 2-1.5 2" />
  </Glyph>
);

export const DividerGlyph = () => (
  <Glyph>
    <path d="M2 8h12M5 3.5h6M5 12.5h6" />
  </Glyph>
);

export const TableGlyph = () => (
  <Glyph>
    <rect x="2" y="3" width="12" height="10" rx="1.5" />
    <path d="M2 6.5h12M6 3v10M10 3v10" />
  </Glyph>
);

/** A row, and a plus under it. */
export const AddRowGlyph = () => (
  <Glyph>
    <rect x="2" y="2.5" width="12" height="5" rx="1" />
    <path d="M8 9.5v5M5.5 12h5" />
  </Glyph>
);

/** A column, and a plus to its right. */
export const AddColumnGlyph = () => (
  <Glyph>
    <rect x="2.5" y="2" width="5" height="12" rx="1" />
    <path d="M12 5.5v5M9.5 8h5" />
  </Glyph>
);

/** A row, and a cross under it. */
export const DeleteRowGlyph = () => (
  <Glyph>
    <rect x="2" y="2.5" width="12" height="5" rx="1" />
    <path d="m6 10 4 4M10 10l-4 4" />
  </Glyph>
);

/** A column, and a cross to its right. */
export const DeleteColumnGlyph = () => (
  <Glyph>
    <rect x="2.5" y="2" width="5" height="12" rx="1" />
    <path d="m10 6 4 4M14 6l-4 4" />
  </Glyph>
);

export const DeleteTableGlyph = () => (
  <Glyph>
    <path d="M13.5 7V4.5a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13h3M2.5 6.5h11M7 6.5V13M10 10l4 4M14 10l-4 4" />
  </Glyph>
);
