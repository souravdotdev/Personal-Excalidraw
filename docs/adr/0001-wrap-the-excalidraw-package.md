# Wrap the Excalidraw package instead of forking it

We want the full Excalidraw editing experience plus local files, folders, icons and Claude editing, without owning an editor. We depend on the published `@excalidraw/excalidraw` package (pinned to 0.18.1) and build every feature through its public props, imperative API and UI slots. A fork would allow deeper changes, but every upstream release would then have to be merged by hand.

## Consequences

Anything the public interface can't do needs custom code on our side or goes without. Upgrading the pinned version is a deliberate step, checked by the end-to-end suite.
