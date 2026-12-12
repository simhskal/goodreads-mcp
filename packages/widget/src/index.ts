export * from "./types.js";
export * from "./client.js";
export { GoodreadsShelfElement } from "./element.js";
export { renderBookshelf } from "./render.js";

import { GoodreadsShelfElement } from "./element.js";

export const TAG_NAME = GoodreadsShelfElement.tagName;

/**
 * Registers the element once. Safe to call from SSR: it does nothing when no
 * custom element registry exists.
 */
export function defineGoodreadsShelf(registry?: CustomElementRegistry): void {
  const target =
    registry ??
    (typeof customElements === "undefined" ? undefined : customElements);
  if (!target || target.get(TAG_NAME)) return;
  target.define(TAG_NAME, GoodreadsShelfElement);
}

if (typeof customElements !== "undefined") defineGoodreadsShelf();
