/**
 * The highlighter for code snippets: the server draws their pictures with it,
 * and the page colours code with it as it is written. The page imports this
 * module only when it needs it, since the grammars are large.
 */
import { createHighlighterCore, type ThemedToken } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { DARK_CARD, type Language, type SnippetTheme } from "./snippet";

const THEMES: Record<SnippetTheme, string> = { dark: "github-dark-default", light: "github-light-default" };

async function create() {
  const shiki = await createHighlighterCore({
    themes: [import("@shikijs/themes/github-dark-default"), import("@shikijs/themes/github-light-default")],
    langs: [
      import("@shikijs/langs/shellscript"),
      import("@shikijs/langs/c"),
      import("@shikijs/langs/cpp"),
      import("@shikijs/langs/csharp"),
      import("@shikijs/langs/css"),
      import("@shikijs/langs/diff"),
      import("@shikijs/langs/dockerfile"),
      import("@shikijs/langs/go"),
      import("@shikijs/langs/graphql"),
      import("@shikijs/langs/html"),
      import("@shikijs/langs/java"),
      import("@shikijs/langs/javascript"),
      import("@shikijs/langs/json"),
      import("@shikijs/langs/jsx"),
      import("@shikijs/langs/kotlin"),
      import("@shikijs/langs/markdown"),
      import("@shikijs/langs/php"),
      import("@shikijs/langs/python"),
      import("@shikijs/langs/ruby"),
      import("@shikijs/langs/rust"),
      import("@shikijs/langs/sql"),
      import("@shikijs/langs/swift"),
      import("@shikijs/langs/toml"),
      import("@shikijs/langs/tsx"),
      import("@shikijs/langs/typescript"),
      import("@shikijs/langs/xml"),
      import("@shikijs/langs/yaml"),
    ],
    // Pure JavaScript: the server bundle needs no WebAssembly file, nor the page more of its security policy.
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });

  /** The card's background, and the colour of text no grammar picks out. */
  const colours = (theme: SnippetTheme) => {
    const { bg, fg } = shiki.getTheme(THEMES[theme]);
    return { bg: theme === "dark" ? DARK_CARD.picture : bg, fg };
  };

  return {
    colours,
    /** The source's lines, each split into coloured pieces that know where in the source they start. */
    lines(source: string, language: Language, theme: SnippetTheme): ThemedToken[][] {
      if (language !== "plaintext") {
        const lang = language === "bash" ? "shellscript" : language;
        return shiki.codeToTokensBase(source, { lang, theme: THEMES[theme] });
      }
      let offset = 0;
      return source.split("\n").map((content) => {
        const line = [{ content, offset, color: colours(theme).fg }];
        offset += content.length + 1;
        return line;
      });
    },
  };
}

export type Highlighter = Awaited<ReturnType<typeof create>>;

let highlighter: Promise<Highlighter> | undefined;

export const loadHighlighter = () => (highlighter ??= create());
