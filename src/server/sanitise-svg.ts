/**
 * SVG from outside the app is untrusted, and ends up inside the user's drawing
 * files. Rather than hunting for what is dangerous, this writes a new SVG out
 * of the parts known to be harmless: drawing elements, their attributes, and
 * references to things inside the same file.
 */

/** Anything else is dropped along with everything inside it. */
const ELEMENTS = new Set(
  [
    "svg g defs symbol use switch title desc style image",
    "path circle ellipse rect line polyline polygon text tspan textPath",
    "linearGradient radialGradient stop pattern clipPath mask marker",
    "filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting",
    "feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur",
    "feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence",
    "animate animateMotion animateTransform set mpath",
  ].flatMap((names) => names.split(" ")),
);

/** Attributes with a prefix are dropped, except these. */
const PREFIXED = new Set(["xlink:href", "xml:space", "xmlns:xlink"]);

const NAMESPACES: Record<string, string> = {
  xmlns: "http://www.w3.org/2000/svg",
  "xmlns:xlink": "http://www.w3.org/1999/xlink",
};

const EMBEDDED_PICTURE = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=\s]*$/i;

/** One piece of markup, or a run of text. */
const TOKEN = new RegExp(
  [
    /<!--[\s\S]*?-->/, // comment
    /<!\[CDATA\[(?<cdata>[\s\S]*?)\]\]>/,
    /<[!?][^>]*>/, // doctype, processing instruction
    /<\/(?<close>[^\s<>]+)\s*>/,
    /<(?<open>[A-Za-z][\w:.-]*)(?<attributes>(?:\s+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"<]*"|'[^'<]*'))?)*)\s*(?<empty>\/?)>/,
    /(?<text>[^<]+)/,
    /</, // not the start of anything
  ]
    .map((part) => part.source)
    .join("|"),
  "g",
);

const ATTRIBUTE = /([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = parseInt(hex ?? decimal, hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** Whether a style sheet or attribute value loads nothing from outside the file. */
const staysInside = (css: string) =>
  // A backslash can spell any of these in disguise.
  !css.includes("\\") &&
  !/@import|image-set|image\(|src\(|javascript:/i.test(css) &&
  count(css, /url\(/gi) === count(css, /url\(\s*["']?#/gi);

/** The attributes worth keeping, written out, or null to drop the element. */
function keptAttributes(element: string, source: string): string | null {
  const kept = new Map<string, string>();
  for (const [, name, double, single] of source.matchAll(ATTRIBUTE)) {
    const value = decode(double ?? single);
    // Animations can rewrite other attributes, including where a link points.
    if (name === "attributeName" && /href|^on/i.test(value.trim())) return null;
    if (/^on/i.test(name) || (name.includes(":") && !PREFIXED.has(name))) continue;
    if (name in NAMESPACES) {
      if (value !== NAMESPACES[name]) continue;
    } else if (name === "href" || name === "xlink:href") {
      if (!value.startsWith("#") && !(element === "image" && EMBEDDED_PICTURE.test(value))) continue;
    } else if (!staysInside(value)) {
      continue;
    }
    kept.set(name, value);
  }
  return Array.from(kept, ([name, value]) => ` ${name}="${escape(value)}"`).join("");
}

/** A safe copy of the SVG, or null if it isn't one. */
export function sanitiseSvg(svg: string): string | null {
  let out = "";
  /** The elements we are inside, outermost first. */
  const open: { name: string; kept: boolean }[] = [];
  /** The contents of the style sheet being read. Checked as a whole, once complete. */
  let css = "";
  const inDropped = () => open.some((element) => !element.kept);

  const close = () => {
    const { name, kept } = open.pop()!;
    if (!kept) return;
    if (name === "style") {
      if (staysInside(css)) out += css.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      css = "";
    }
    out += `</${name}>`;
  };

  for (const { groups } of svg.matchAll(TOKEN)) {
    const { open: name, attributes, empty, close: closing, text, cdata } = groups!;
    if (name) {
      // The file is a single <svg> element.
      if (!open.length && (out || name !== "svg")) continue;
      const allowed = !inDropped() && open.at(-1)?.name !== "style" && ELEMENTS.has(name);
      const written = allowed ? keptAttributes(name, attributes) : null;
      if (written !== null) out += `<${name}${written}>`;
      open.push({ name, kept: written !== null });
      if (empty) close();
    } else if (closing) {
      const at = open.findLastIndex((element) => element.name === closing);
      if (at >= 0) while (open.length > at) close();
    } else if (open.length && !inDropped()) {
      const content = cdata ?? (text === undefined ? "" : decode(text));
      if (open.at(-1)!.name === "style") css += content;
      else out += escape(content);
    }
  }
  while (open.length) close();
  return out || null;
}
