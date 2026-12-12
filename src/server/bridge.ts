// The tab bridge: the WebSocket to the browser. One tab at a time is the active
// one, the only one that edits, and it can be asked to do things.
import type { Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import {
  BRIDGE_PATH,
  type ServerMessage,
  type TabMessage,
  type TabRequestName,
  type TabRequests,
} from "../shared/protocol";

/** How long a tab gets to save before another takes over regardless. */
const RELEASE_MS = 3000;

/** A request to the tab that couldn't be carried out. The message is fit to show. */
export class TabError extends Error {}

interface Waiting {
  tab: WebSocket;
  settle(response: Extract<TabMessage, { type: "response" }> | TabError): void;
}

export function createBridge(server: Server) {
  const sockets = new WebSocketServer({ server, path: BRIDGE_PATH });
  /** The tab that may edit, if any. */
  let active: WebSocket | undefined;
  /** Requests that haven't been answered yet, by id. */
  const waiting = new Map<number, Waiting>();
  let lastId = 0;
  /** Settles when the last handover asked for so far is done. */
  let handovers: Promise<void> = Promise.resolve();

  const send = (tab: WebSocket, message: ServerMessage) => tab.send(JSON.stringify(message));

  function ask<N extends TabRequestName>(
    tab: WebSocket,
    name: N,
    params: TabRequests[N]["params"],
    timeoutMs: number,
  ): Promise<TabRequests[N]["result"]> {
    const id = ++lastId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => waiting.get(id)?.settle(new TabError("The tab didn't answer. Ask the user to bring it to the front.")),
        timeoutMs,
      );
      waiting.set(id, {
        tab,
        settle(response) {
          clearTimeout(timer);
          waiting.delete(id);
          if (response instanceof TabError) reject(response);
          else if ("error" in response) reject(new TabError(response.error));
          else resolve(response.result as TabRequests[N]["result"]);
        },
      });
      send(tab, { type: "request", id, name, params } as ServerMessage);
    });
  }

  /** Makes `tab` the active one, once the tab that was has saved its work. */
  async function handOver(tab: WebSocket) {
    if (tab.readyState !== WebSocket.OPEN) return;
    if (active && active !== tab) {
      // A frozen tab isn't waited for. It lets go when it wakes up.
      await ask(active, "release", {}, RELEASE_MS).catch((error) => console.error("Handover:", error.message));
      active = undefined;
    }
    if (tab.readyState !== WebSocket.OPEN) return;
    active = tab;
    send(tab, { type: "active" });
  }

  sockets.on("connection", (tab) => {
    tab.on("message", (data) => {
      let message: TabMessage;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      if (message?.type === "claim") {
        handovers = handovers.then(() => handOver(tab)).catch((error) => console.error(error));
      } else if (message?.type === "response") {
        const request = waiting.get(message.id);
        if (request?.tab === tab) request.settle(message);
      }
    });
    tab.on("close", () => {
      if (active === tab) active = undefined;
      for (const request of waiting.values()) {
        if (request.tab === tab) request.settle(new TabError("The tab was closed."));
      }
    });
    // "close" follows, and does the tidying up.
    tab.on("error", (error) => console.error("Tab connection:", error.message));
  });

  return {
    /** Tells every open tab something. */
    announce(message: ServerMessage) {
      for (const tab of sockets.clients) if (tab.readyState === WebSocket.OPEN) send(tab, message);
    },
    /** Asks the active tab to do something. Rejects with a TabError if it can't. */
    async request<N extends TabRequestName>(
      name: N,
      params: TabRequests[N]["params"],
      timeoutMs: number,
    ): Promise<TabRequests[N]["result"]> {
      await handovers;
      if (!active) throw new TabError("No tab of the app is active. Ask the user to open the app, or to press \"Use here\" in a tab that is already open.");
      return ask(active, name, params, timeoutMs);
    },
    close() {
      for (const tab of sockets.clients) tab.terminate();
      sockets.close();
    },
  };
}

export type Bridge = ReturnType<typeof createBridge>;
