// Loaded before the app bundle, so the editor sees both of these from the start.

// The editor's fonts are served from /fonts/.
window.EXCALIDRAW_ASSET_PATH = "/";

// The editor still lists https://esm.sh as a fallback for every font, and the
// browser reports a content security policy violation for each one even when
// the local file loads. Drop them.
const NativeFontFace = window.FontFace;
window.FontFace = class extends NativeFontFace {
  constructor(family, source, descriptors) {
    if (typeof source === "string") {
      source = source.replace(/,\s*url\(https:\/\/esm\.sh\/[^)]*\)(\s*format\([^)]*\))?/g, "");
    }
    super(family, source, descriptors);
  }
};
