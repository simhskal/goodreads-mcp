export const DEFAULT_HOSTED_URL = "https://goodreads-mcp-chi.vercel.app";

export interface WidgetSnippetInput {
  baseUrl: string;
  widgetId?: string;
  shelf?: string;
  layout?: string;
  theme?: string;
  limit?: number;
  showStats?: boolean;
  hideBadge?: boolean;
}

export interface WidgetSnippets {
  html: string;
  react: string;
  svgMarkdown: string;
  jsonUrl: string;
  studioUrl: string;
  /** Present when no widget id exists yet: what the reader does to get one. */
  nextStep?: string;
}

export interface WidgetSnippetOptions {
  shelf?: string;
  layout?: string;
  theme?: string;
  limit?: number;
}

export const WIDGET_PLACEHOLDER = "YOUR_WIDGET_ID";
const WIDGET_ID = /^w_[A-Za-z0-9_-]{20,64}$/;
const SHELF = /^[A-Za-z0-9_-]{1,64}$/;
const LAYOUTS = new Set(["shelf", "grid", "strip", "currently-reading"]);
const THEMES = new Set(["editorial", "dark", "minimal", "spines"]);
const CARD_THEMES = new Set(["editorial", "dark", "minimal"]);

/**
 * One place builds every embed string the site, the connect page, and the MCP
 * tool return, so they never drift.
 */
export function widgetSnippets(input: WidgetSnippetInput): WidgetSnippets {
  const baseUrl = input.baseUrl.replace(/\/+$/, "");
  const shelf =
    input.shelf && SHELF.test(input.shelf) ? input.shelf : "currently-reading";
  const layout =
    input.layout && LAYOUTS.has(input.layout) ? input.layout : "shelf";
  const theme =
    input.theme && THEMES.has(input.theme) ? input.theme : "editorial";
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 12), 1), 100);
  const widgetId =
    input.widgetId && WIDGET_ID.test(input.widgetId)
      ? input.widgetId
      : undefined;
  // Goodreads serves shelf RSS only with the owner's feed key, so every embed
  // goes through a widget id; the key stays encrypted on the hosted server.
  const id = widgetId ?? WIDGET_PLACEHOLDER;
  const identity = `widget="${id}"`;
  const flags = [
    input.showStats ? "show-stats" : "",
    input.hideBadge ? "hide-badge" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const attributes = [
    identity,
    `shelf="${shelf}"`,
    `layout="${layout}"`,
    `theme="${theme}"`,
    `limit="${limit}"`,
    flags,
  ]
    .filter(Boolean)
    .join(" ");

  const html = `<script type="module" src="${baseUrl}/sdk/v1/goodreads-shelf.js"></script>
<goodreads-shelf ${attributes}></goodreads-shelf>`;

  const reactProps = [
    identity,
    `shelf="${shelf}"`,
    `layout="${layout}"`,
    `theme="${theme}"`,
    `limit={${limit}}`,
    input.showStats ? "showStats" : "",
    input.hideBadge ? "hideBadge" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const react = `import { GoodreadsShelf } from "@organized-chaos/goodreads-widget/react";

<GoodreadsShelf ${reactProps} />`;

  const cardTheme = CARD_THEMES.has(theme) ? theme : "editorial";
  const svgMarkdown = `[![Reading shelf](${baseUrl}/api/v1/card.svg?widget=${id}&shelf=${shelf}&theme=${cardTheme})](${baseUrl})`;

  const params = new URLSearchParams({ shelf, limit: String(limit) });
  const jsonUrl = `${baseUrl}/api/v1/widget/${encodeURIComponent(id)}?${params.toString()}`;

  return {
    html,
    react,
    svgMarkdown,
    jsonUrl,
    studioUrl: widgetId
      ? `${baseUrl}/?widget=${widgetId}#studio`
      : `${baseUrl}/#studio`,
    ...(widgetId
      ? {}
      : {
          nextStep: `Goodreads only shares shelves with your private feed key, so embeds need a widget id. Connect at ${baseUrl}/connect, turn on the website widget, and replace ${WIDGET_PLACEHOLDER} with the id it shows.`,
        }),
  };
}

export function escapeHtmlAttribute(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char]!,
  );
}
