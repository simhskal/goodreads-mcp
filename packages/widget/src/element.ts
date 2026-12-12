import { DEFAULT_BASE_URL, fetchBookshelf, fetchDemoShelf } from "./client.js";
import { renderBookshelf } from "./render.js";
import {
  LAYOUTS,
  THEMES,
  type BookshelfLayout,
  type BookshelfPayload,
  type BookshelfTheme,
} from "./types.js";

const RELOAD_ATTRIBUTES = new Set([
  "user",
  "widget",
  "demo",
  "shelf",
  "limit",
  "base-url",
]);

// Node has no HTMLElement. Extending a placeholder keeps importing this module
// (SSR, tests, bundlers) safe; the real class is only registered in a browser.
const HTMLElementBase: typeof HTMLElement =
  typeof HTMLElement === "undefined"
    ? (class {} as unknown as typeof HTMLElement)
    : HTMLElement;

export class GoodreadsShelfElement extends HTMLElementBase {
  static readonly tagName = "goodreads-shelf";

  static get observedAttributes(): string[] {
    return [
      "user",
      "widget",
      "demo",
      "shelf",
      "limit",
      "layout",
      "theme",
      "show-stats",
      "hide-badge",
      "base-url",
    ];
  }

  #root: ShadowRoot | null = null;
  #payload: BookshelfPayload | undefined;
  #error: string | undefined;
  #loading = false;
  #request = 0;

  connectedCallback(): void {
    if (!this.#root) this.#root = this.attachShadow({ mode: "open" });
    this.#render();
    void this.#load();
  }

  disconnectedCallback(): void {
    // Invalidate any in-flight response for a detached element.
    this.#request += 1;
  }

  attributeChangedCallback(
    name: string,
    previous: string | null,
    next: string | null,
  ): void {
    if (previous === next || !this.isConnected) return;
    if (RELOAD_ATTRIBUTES.has(name)) void this.#load();
    else this.#render();
  }

  /** Refetch the shelf without changing attributes. */
  refresh(): void {
    void this.#load();
  }

  get data(): BookshelfPayload | undefined {
    return this.#payload;
  }

  async #load(): Promise<void> {
    const demo = this.getAttribute("demo")?.trim() || undefined;
    const user = this.getAttribute("user")?.trim() || undefined;
    const widget = this.getAttribute("widget")?.trim() || undefined;
    if (!demo && !user && !widget) {
      this.#payload = undefined;
      this.#loading = false;
      this.#error = "Add a user, widget, or demo attribute to this shelf.";
      this.#render();
      return;
    }

    const token = ++this.#request;
    this.#loading = true;
    this.#error = undefined;
    this.#render();

    try {
      const payload = demo
        ? await fetchDemoShelf(demo)
        : await fetchBookshelf({
            ...(user ? { user } : {}),
            ...(widget ? { widget } : {}),
            shelf: this.shelf,
            limit: this.limit,
            baseUrl: this.baseUrl,
          });
      if (token !== this.#request) return;
      this.#payload = payload;
    } catch (error) {
      if (token !== this.#request) return;
      this.#error =
        error instanceof Error && error.message
          ? error.message
          : "This shelf could not be loaded.";
    } finally {
      if (token === this.#request) {
        this.#loading = false;
        this.#render();
      }
    }
  }

  #render(): void {
    if (!this.#root) return;
    this.#root.innerHTML = renderBookshelf({
      payload: this.#payload,
      loading: this.#loading,
      ...(this.#error ? { error: this.#error } : {}),
      layout: this.layout,
      theme: this.theme,
      showStats: this.hasAttribute("show-stats"),
      hideBadge: this.hasAttribute("hide-badge"),
      baseUrl: this.baseUrl,
      shelf: this.shelf,
    });
    this.#wireCovers();
    this.#root
      .querySelector("button.retry")
      ?.addEventListener("click", () => void this.#load());
  }

  /**
   * Swap a failing cover for the Open Library copy, then for the typographic
   * spine. A shelf never shows a broken image.
   */
  #wireCovers(): void {
    for (const image of this.#root?.querySelectorAll<HTMLImageElement>(
      "img[data-cover]",
    ) ?? []) {
      image.addEventListener("error", () => {
        const fallback = image.dataset.fallback;
        if (fallback && image.src !== fallback) {
          image.dataset.fallback = "";
          image.src = fallback;
          return;
        }
        image.hidden = true;
        const spine = image.nextElementSibling;
        if (spine instanceof HTMLElement) spine.hidden = false;
      });
    }
  }

  private get shelf(): string {
    return this.getAttribute("shelf")?.trim() || "currently-reading";
  }

  private get limit(): number {
    const value = Number(this.getAttribute("limit") ?? 12);
    if (!Number.isFinite(value) || value < 1) return 12;
    return Math.min(Math.trunc(value), 100);
  }

  private get layout(): BookshelfLayout {
    const value = this.getAttribute("layout");
    return LAYOUTS.includes(value as BookshelfLayout)
      ? (value as BookshelfLayout)
      : "shelf";
  }

  private get theme(): BookshelfTheme {
    const value = this.getAttribute("theme");
    return THEMES.includes(value as BookshelfTheme)
      ? (value as BookshelfTheme)
      : "editorial";
  }

  private get baseUrl(): string {
    return this.getAttribute("base-url")?.trim() || DEFAULT_BASE_URL;
  }
}
