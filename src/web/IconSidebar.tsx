import { Sidebar } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";
import type { Icon } from "../shared/protocol";
import { iconUrl, searchIcons } from "./api";
import { insertIcon } from "./insertIcon";

const NAME = "icons";

export const IconSidebarTrigger = () => (
  <Sidebar.Trigger name={NAME} title="Icons">
    Icons
  </Sidebar.Trigger>
);

function IconSearch({ api }: { api: ExcalidrawImperativeAPI }) {
  const [query, setQuery] = useState("");
  const [icons, setIcons] = useState<Icon[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    searchIcons({ query }, controller.signal).then(
      (result) => setIcons(result.icons),
      () => {},
    );
    return () => controller.abort();
  }, [query]);

  const insert = (icon: Icon) =>
    insertIcon(api, icon.id).catch(() => api.setToast({ message: `Couldn't add ${icon.name}` }));

  return (
    <div className="icons">
      <input
        type="search"
        className="icons-search"
        aria-label="Search icons"
        placeholder="Search icons"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="icons-results">
        <div className="icons-grid">
          {icons.map((icon) => (
            <button
              key={icon.id}
              type="button"
              className="icons-item"
              title={`${icon.name} (${icon.set})`}
              aria-label={`Insert ${icon.name} (${icon.set})`}
              onClick={() => insert(icon)}
            >
              <img src={iconUrl(icon.id)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function IconSidebar({ api }: { api: ExcalidrawImperativeAPI | null }) {
  const [docked, setDocked] = useState(false);
  return (
    <Sidebar name={NAME} docked={docked} onDock={setDocked}>
      <Sidebar.Header>Icons</Sidebar.Header>
      {api && <IconSearch api={api} />}
    </Sidebar>
  );
}
