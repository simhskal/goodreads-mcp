import { createElement } from "react";
import type { CSSProperties, ReactElement } from "react";
import { defineGoodreadsShelf } from "./index.js";
import type { BookshelfLayout, BookshelfTheme } from "./types.js";

// Safe during SSR: defineGoodreadsShelf is a no-op without a DOM.
defineGoodreadsShelf();

export interface GoodreadsShelfProps {
  user?: string;
  widget?: string;
  demo?: string;
  shelf?: string;
  limit?: number;
  layout?: BookshelfLayout;
  theme?: BookshelfTheme;
  showStats?: boolean;
  hideBadge?: boolean;
  baseUrl?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * `<GoodreadsShelf />` renders the same custom element as the script tag, so
 * React and non-React embeds share one implementation.
 */
export function GoodreadsShelf({
  user,
  widget,
  demo,
  shelf = "currently-reading",
  limit = 12,
  layout = "shelf",
  theme = "editorial",
  showStats = false,
  hideBadge = false,
  baseUrl,
  className,
  style,
}: GoodreadsShelfProps): ReactElement {
  if (!user && !widget && !demo) {
    throw new Error("GoodreadsShelf needs a user, widget, or demo prop.");
  }
  return createElement("goodreads-shelf", {
    ...(user ? { user } : {}),
    ...(widget ? { widget } : {}),
    ...(demo ? { demo } : {}),
    shelf,
    limit: String(limit),
    layout,
    theme,
    ...(showStats ? { "show-stats": "" } : {}),
    ...(hideBadge ? { "hide-badge": "" } : {}),
    ...(baseUrl ? { "base-url": baseUrl } : {}),
    ...(className ? { class: className } : {}),
    ...(style ? { style } : {}),
  });
}
