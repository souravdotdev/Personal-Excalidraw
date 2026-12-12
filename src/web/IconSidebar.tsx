import { Sidebar } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";
import type { Icon, IconCategory, IconSearchResult } from "../shared/protocol";
import { ApiError, iconUrl, readIcon, readIconCategories, searchIcons } from "./api";
import { insertIcon } from "./insertIcon";
import { insertShape, shapeThumbnail } from "./insertShape";

const NAME = "icons";
/** Milliseconds. */
const TYPING_PAUSE = 250;

export const IconSidebarTrigger = () => (
  <Sidebar.Trigger name={NAME} title="Icons">
    Icons
  </Sidebar.Trigger>
);

/** One search and the pages of it fetched so far. */
interface Results extends IconSearchResult {
  query: string;
  category: string;
}

function useIconSearch(query: string, category: string) {
  const [results, setResults] = useState<Results>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    // Waits for a pause in typing, so that Iconify isn't asked about every letter.
    const timer = setTimeout(
      () =>
        searchIcons({ query, category }, controller.signal).then(
          (found) => setResults({ ...found, query, category }),
          () => controller.signal.aborted || setFailed(true),
        ),
      query ? TYPING_PAUSE : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, category]);

  async function showMore() {
    const shown = results!;
    const next = await searchIcons({ ...shown, offset: shown.icons.length });
    // Dropped if the search changed in the meantime, or this page already arrived.
    setResults((current) => (current === shown ? { ...shown, icons: [...shown.icons, ...next.icons] } : current));
  }

  return { results, failed, showMore };
}

function ShapeThumbnail({ id }: { id: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    shapeThumbnail(id).then(setSrc, () => {});
  }, [id]);
  return src && <img src={src} alt="" />;
}

/**
 * An icon from Iconify. An image can't carry the app's header, and the server
 * only asks Iconify for requests that do, so the SVG is fetched here.
 */
function IconifyPicture({ id }: { id: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let url: string | undefined;
    readIcon(id).then(
      (svg) => setSrc((url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })))),
      () => {},
    );
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return src && <img src={src} alt="" />;
}

function IconBrowser({ api }: { api: ExcalidrawImperativeAPI }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<IconCategory[]>([]);
  const { results, failed, showMore } = useIconSearch(query, category);

  useEffect(() => {
    readIconCategories().then(setCategories, () => {});
  }, []);

  const insert = (icon: Icon) =>
    (icon.kind === "elements" ? insertShape : insertIcon)(api, icon.id).catch((error) => {
      const reason = error instanceof ApiError && error.code === "unreachable" ? ` ${error.message}` : "";
      api.setToast({ message: `Couldn't add ${icon.name}.${reason}` });
    });

  return (
    <div className="icons">
      {/* Not type="search": the editor would treat Delete and Backspace in it as
          meant for the drawing. */}
      <input
        type="text"
        role="searchbox"
        className="icons-search"
        aria-label="Search icons"
        placeholder="Search icons"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="icons-categories" role="group" aria-label="Icon category">
        {[{ id: "", label: "All" }, ...categories].map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
            {label}
          </button>
        ))}
      </div>
      {/* A new search starts at the top. */}
      <div className="icons-results" key={`${results?.category}/${results?.query}`}>
        {failed && <p role="alert">Couldn't search icons.</p>}
        {results?.iconifyUnreachable ? (
          <p role="status">
            {results.total === 0
              ? `No built-in icons match “${results.query}”, and Iconify can't be reached. Check your internet connection.`
              : "Iconify can't be reached, so only icons you've used before are shown."}
          </p>
        ) : (
          results?.total === 0 && <p>No icons match “{results.query}”</p>
        )}
        {results?.icons.some((icon) => icon.iconify) && (
          <p className="icons-note">Icons with a licence under them are from Iconify.</p>
        )}
        <div className="icons-grid">
          {results?.icons.map((icon) => {
            const source = icon.iconify ? `${icon.set}, from Iconify, ${icon.iconify.licence}` : icon.set;
            return (
              <button
                key={icon.id}
                type="button"
                className="icons-item"
                title={`${icon.name} (${source})`}
                aria-label={`Insert ${icon.name} (${source})`}
                onClick={() => insert(icon)}
              >
                {icon.kind === "elements" ? (
                  <ShapeThumbnail id={icon.id} />
                ) : icon.iconify ? (
                  <IconifyPicture id={icon.id} />
                ) : (
                  <img src={iconUrl(icon.id)} alt="" loading="lazy" />
                )}
                {icon.iconify && <span className="icons-licence">{icon.iconify.licence}</span>}
              </button>
            );
          })}
        </div>
        {results && results.icons.length < results.total && (
          <button type="button" className="icons-more" onClick={() => showMore().catch(() => {})}>
            Show more
          </button>
        )}
      </div>
    </div>
  );
}

export function IconSidebar({ api }: { api: ExcalidrawImperativeAPI | null }) {
  const [docked, setDocked] = useState(false);
  return (
    <Sidebar name={NAME} docked={docked} onDock={setDocked}>
      <Sidebar.Header>Icons</Sidebar.Header>
      {api && <IconBrowser api={api} />}
    </Sidebar>
  );
}
