import { logInternalError } from "./errors.js";
import { fetchGoodreadsRss } from "./rss.js";
import {
  createLibrary,
  getBook,
  getCurrentlyReading,
  getReadingList,
  getRecentlyRead,
  listShelves,
  readingBrief,
  readingStats,
  searchLibrary,
} from "./library.js";
import { fetchOpenLibraryBook } from "./open-library.js";
import {
  DEFAULT_HOSTED_URL,
  widgetSnippets,
  type WidgetSnippetOptions,
} from "./snippets.js";
import type { Book, Library } from "./types.js";

export interface GoodreadsLibraryConfig {
  userId?: string;
  rssKey?: string;
  /** Parsed Goodreads library export. When set, RSS failures fall back to it. */
  books?: readonly Book[];
  fetch?: typeof globalThis.fetch;
  /** Origin used when building embed snippets. */
  hostedBaseUrl?: string;
  widgetId?: string;
}

export class GoodreadsRssLibraryService {
  readonly #userId: string | undefined;
  readonly #rssKey: string | undefined;
  readonly #imported: Book[] | undefined;
  readonly #fetch: typeof globalThis.fetch | undefined;
  readonly #hostedBaseUrl: string;
  readonly #widgetId: string | undefined;
  readonly #cache = new Map<string, Promise<Book[]>>();

  constructor(config: GoodreadsLibraryConfig) {
    this.#userId = config.userId;
    this.#rssKey = config.rssKey;
    this.#imported = config.books ? [...config.books] : undefined;
    this.#fetch = config.fetch;
    this.#hostedBaseUrl = config.hostedBaseUrl ?? DEFAULT_HOSTED_URL;
    this.#widgetId = config.widgetId;
  }

  async #liveBooks(shelf?: string): Promise<Book[]> {
    const userId = this.#userId;
    if (!userId) return [];
    const key = shelf ?? "";
    let pending = this.#cache.get(key);
    if (!pending) {
      pending = fetchGoodreadsRss({
        userId,
        ...(this.#rssKey ? { key: this.#rssKey } : {}),
        ...(shelf ? { shelf } : {}),
        ...(this.#fetch ? { fetch: this.#fetch } : {}),
        limit: 100,
      }).catch((error: unknown) => {
        this.#cache.delete(key);
        throw error;
      });
      this.#cache.set(key, pending);
    }
    return pending;
  }

  async #library(shelf?: string): Promise<Library> {
    const imported = this.#imported;
    if (!this.#userId) {
      if (!imported) {
        throw new Error(
          "Set GOODREADS_USER_ID or provide a Goodreads CSV export.",
        );
      }
      return createLibrary(imported);
    }
    try {
      return createLibrary(imported ?? [], await this.#liveBooks(shelf));
    } catch (error) {
      if (imported) return createLibrary(imported);
      throw error;
    }
  }

  async listShelves(): Promise<string[]> {
    return listShelves(await this.#library());
  }

  async getReadingList(shelf: string, limit: number): Promise<Book[]> {
    return getReadingList(await this.#library(shelf), shelf, limit);
  }

  async getCurrentlyReading(limit: number): Promise<Book[]> {
    return getCurrentlyReading(await this.#library("currently-reading"), limit);
  }

  async getRecentlyRead(limit: number): Promise<Book[]> {
    return getRecentlyRead(await this.#library("read"), limit);
  }

  async readingStats(year?: number) {
    return readingStats(await this.#library("read"), year);
  }

  async readingBrief(year?: number) {
    return readingBrief(await this.#library("read"), year);
  }

  async searchLibrary(query: string, limit: number): Promise<Book[]> {
    return searchLibrary(await this.#library(), query, limit);
  }

  async getWidgetSnippet(input: WidgetSnippetOptions = {}) {
    // A configured id alone carries no information about the hosted allowlist.
    if (this.#widgetId && !input.shelf) {
      throw new Error(
        "Choose a shared shelf explicitly when using a configured widget ID.",
      );
    }
    return widgetSnippets({
      baseUrl: this.#hostedBaseUrl,
      ...(this.#widgetId ? { widgetId: this.#widgetId } : {}),
      ...(this.#userId ? { publicUserId: this.#userId } : {}),
      shelf: input.shelf ?? "currently-reading",
      ...(input.layout ? { layout: input.layout } : {}),
      ...(input.theme ? { theme: input.theme } : {}),
      limit: input.limit ?? 6,
      showStats: true,
    });
  }

  async getBook(lookup: { isbn?: string; title?: string }) {
    const book = getBook(await this.#library(), lookup);
    if (!book) return { found: false as const };
    const isbn = book.isbn13 ?? book.isbn ?? lookup.isbn;
    if (!isbn) return book;

    try {
      const metadata = await fetchOpenLibraryBook(isbn, {
        ...(this.#fetch ? { fetch: this.#fetch } : {}),
      });
      if (!metadata) return book;
      return {
        ...metadata,
        ...book,
        openLibrary: metadata,
      };
    } catch (error) {
      logInternalError(error);
      return book;
    }
  }
}
