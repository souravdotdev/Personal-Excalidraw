// This tab's end of the WebSocket to the server.
import {
  BRIDGE_PATH,
  type ServerMessage,
  type TabMessage,
  type TabRequestName,
  type TabRequests,
} from "../shared/protocol";

const RECONNECT_MS = 1000;

/** How this tab carries out each thing the server can ask of it. */
export type TabHandlers = {
  [N in TabRequestName]: (params: TabRequests[N]["params"]) => Promise<TabRequests[N]["result"]>;
};

interface Options {
  /** This tab is now the one that may edit. */
  onActive(): void;
  /** The server now uses another drawings folder. */
  onFolder(path: string): void;
  handlers: TabHandlers;
}

/** Connects, asking to be the active tab, and stays connected. */
export function connectBridge({ onActive, onFolder, handlers }: Options) {
  let socket: WebSocket;
  let reconnect: number | undefined;
  let closed = false;
  /**
   * Whether to claim on (re)connecting: yes for a tab that has just been
   * opened or was active, no for one that another took over from.
   */
  let wantsActive = true;

  const send = (to: WebSocket, message: TabMessage) => {
    if (to.readyState === WebSocket.OPEN) to.send(JSON.stringify(message));
  };

  function open() {
    const current = new WebSocket(`ws://${location.host}${BRIDGE_PATH}`);
    socket = current;
    current.onopen = () => {
      if (wantsActive) send(current, { type: "claim" });
    };
    current.onmessage = async ({ data }) => {
      const message: ServerMessage = JSON.parse(data);
      if (message.type === "active") return onActive();
      if (message.type === "folder") return onFolder(message.path);

      const { id, name, params } = message;
      if (name === "release") wantsActive = false;
      try {
        send(current, { type: "response", id, result: await (handlers[name] as (params: unknown) => Promise<unknown>)(params) });
      } catch (error) {
        send(current, { type: "response", id, error: (error as Error).message });
      }
    };
    current.onclose = () => {
      if (!closed) reconnect = window.setTimeout(open, RECONNECT_MS);
    };
  }

  open();

  return {
    /** Asks to be the active tab, taking over from whichever is. */
    claim() {
      wantsActive = true;
      send(socket, { type: "claim" });
    },
    close() {
      closed = true;
      clearTimeout(reconnect);
      socket.close();
    },
  };
}
