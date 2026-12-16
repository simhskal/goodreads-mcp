import type { WidgetConfig } from "./types.js";

/**
 * Shelves a widget shares when its owner has not listed any. A fixed set, so a
 * public widget id can't be used to fetch arbitrary shelves with the owner's
 * key. Matches the shelves the site's widget studio offers.
 */
export const DEFAULT_WIDGET_SHELVES: readonly string[] = [
  "read",
  "currently-reading",
  "to-read",
  "favorites",
];

/**
 * Public requests may only read shelves the owner shares. An empty list means
 * the standard shelves, never "any name": each unknown shelf would otherwise
 * cost an RSS fetch with the owner's key and a cache row.
 */
export function isShelfAllowed(
  config: Pick<WidgetConfig, "allowedShelves">,
  shelf: string,
): boolean {
  const shared = config.allowedShelves.length
    ? config.allowedShelves
    : DEFAULT_WIDGET_SHELVES;
  return shared.includes(shelf);
}
