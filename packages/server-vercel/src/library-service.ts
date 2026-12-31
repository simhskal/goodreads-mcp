import {
  clientFacingMessage,
  fetchOpenLibraryBook,
  widgetSnippets,
  type WidgetSnippetOptions,
} from "@organized-chaos/goodreads-mcp-core";
import { decryptCredential } from "./crypto.js";
import { LibraryRepository } from "./repository.js";
import { fetchShelf, shelfCacheKey } from "./rss.js";
import { publicBaseUrl } from "./config.js";
import { isShelfAllowed, sharedShelves, sharesYear } from "./widget-shelves.js";
import { defaultStackYear, type StackBook } from "../../stacked/src/stack.js";
import type { WidgetUpdate } from "./types.js";

export interface ConfigureWidgetInput extends WidgetSnippetOptions {
  enabled: boolean;
  widgetId?: string;
  shelfMode?: "add" | "replace";
  shelves?: string[];
  showReviews?: boolean;
  showStats?: boolean;
}

export interface YearInBooks {
  year: number;
  years: number[];
  /** The live feed was full and no export fills in the rest. */
  partial: boolean;
  books: StackBook[];
}

export class StoredLibraryService {
  constructor(
    private readonly repository: LibraryRepository,
    private readonly authUserId: string,
  ) {}

  async listShelves() {
    return [
      ...new Set([
        "currently-reading",
        "read",
        "to-read",
        ...(await this.repository.shelves(this.authUserId)),
      ]),
    ];
  }

  async getReadingList(shelf: string, limit: number, includeReviews = false) {
    const stored = await this.repository.list(
      this.authUserId,
      shelf,
      limit,
      includeReviews,
    );
    if (stored.length >= limit) return stored;
    try {
      if (!(await this.refreshShelf(shelf))) return stored;
      return (
        await this.repository.list(
          this.authUserId,
          shelf,
          limit,
          includeReviews,
        )
      ).slice(0, limit);
    } catch (error) {
      if (stored.length) return { books: stored, warning: message(error) };
      throw error;
    }
  }

  getCurrentlyReading(limit: number) {
    return this.getReadingList("currently-reading", limit);
  }

  getRecentlyRead(limit: number) {
    return this.getReadingList("read", limit);
  }

  readingBrief(year?: number) {
    return this.repository.readingBrief(this.authUserId, year);
  }

  async readingStats(year?: number) {
    const stats = await this.repository.stats(this.authUserId, year);
    const elapsedMonths = year
      ? 12
      : monthsBetween(
          String(stats?.firstFinished ?? ""),
          String(stats?.lastFinished ?? ""),
        );
    return {
      ...stats,
      year: year ?? null,
      booksPerMonth: elapsedMonths
        ? Number((Number(stats?.booksRead ?? 0) / elapsedMonths).toFixed(2))
        : 0,
    };
  }

  /** Books finished in one year, plus the years worth offering. */
  async yearInBooks(year?: number): Promise<YearInBooks> {
    try {
      await this.refreshShelf("read");
    } catch (error) {
      // A saved year is better than an error page while Goodreads is down.
      console.error("Year refresh failed:", message(error));
    }
    const { years, partial } = await this.repository.finishedYears(
      this.authUserId,
    );
    const chosen = year ?? defaultStackYear(years);
    return {
      year: chosen,
      years,
      partial,
      books: years.includes(chosen)
        ? await this.repository.finishedIn(this.authUserId, chosen)
        : [],
    };
  }

  searchLibrary(query: string, limit: number) {
    return this.repository.search(this.authUserId, query, limit);
  }

  async getBook(lookup: { isbn?: string; title?: string }) {
    const query = lookup.isbn ?? lookup.title;
    if (!query) throw new Error("Provide isbn or title.");
    const book = await this.repository.book(this.authUserId, query);
    if (!book) return { found: false };
    const identifier = String(book.isbn13 ?? book.isbn ?? "");
    return {
      ...book,
      openLibrary: identifier ? await fetchOpenLibraryBook(identifier) : null,
    };
  }

  async getWidgetSnippet(input: WidgetSnippetOptions = {}) {
    const profile = await this.repository.profile(this.authUserId);
    if (!profile) {
      throw new Error("Connect a Goodreads account before using this tool.");
    }
    const widgets = await this.repository.widgetsForUser(this.authUserId);
    const widget = widgets.find(
      (entry) =>
        entry.enabled && (!input.shelf || isShelfAllowed(entry, input.shelf)),
    );
    if (!widget && widgets.some((entry) => entry.enabled)) {
      throw new Error(
        "This shelf is not shared. Choose a shared shelf or update the widget settings.",
      );
    }
    const snippets = widgetSnippets({
      baseUrl: publicBaseUrl(),
      ...(widget
        ? { widgetId: widget.widgetId }
        : { publicUserId: profile.goodreadsUserId }),
      shelf: input.shelf ?? widget?.allowedShelves[0] ?? "currently-reading",
      ...((input.layout ?? widget?.defaultLayout)
        ? { layout: input.layout ?? widget?.defaultLayout }
        : {}),
      ...((input.theme ?? widget?.defaultTheme)
        ? { theme: input.theme ?? widget?.defaultTheme }
        : {}),
      limit: input.limit ?? 6,
      showStats: widget?.showStats ?? true,
      sharesYear: widget ? sharesYear(widget) : false,
    });
    if (!widget && snippets.nextStep) {
      snippets.nextStep +=
        " With account:write, you can also use configure_widget with enabled set to true and then request the snippet again.";
    }
    return widget ? { ...snippets, widgetId: widget.widgetId } : snippets;
  }

  async configureWidget(input: ConfigureWidgetInput) {
    const profile = await this.repository.profile(this.authUserId);
    if (!profile) {
      throw new Error("Connect a Goodreads account before using this tool.");
    }
    const widgets = await this.repository.widgetsForUser(this.authUserId);
    if (!input.widgetId && widgets.length > 1) {
      throw new Error(
        "Specify the widgetId to update. This account has multiple widgets.",
      );
    }
    const current = input.widgetId
      ? widgets.find((widget) => widget.widgetId === input.widgetId)
      : widgets[0];
    if (!current && (input.widgetId || !input.enabled)) {
      throw new Error("No matching widget was found for this account.");
    }
    let shelves = input.shelves;
    if (input.shelfMode === "add") {
      if (!shelves?.length)
        throw new Error("Provide at least one shelf to add.");
      // Never re-enable old shelves by adding to a disabled widget.
      const existing = current?.enabled ? sharedShelves(current) : [];
      shelves = [...new Set([...existing, ...shelves])];
      if (shelves.length > 20)
        throw new Error("A widget can share at most 20 shelves.");
    } else if (current?.enabled && shelves && input.shelfMode !== "replace") {
      const proposed = { allowedShelves: shelves };
      if (
        sharedShelves(current).some((shelf) => !isShelfAllowed(proposed, shelf))
      ) {
        throw new Error(
          "This would remove shared shelves. Use shelfMode add to preserve them, or confirm the full list before using replace.",
        );
      }
    }
    const update: WidgetUpdate = {
      enabled: input.enabled,
      ...(shelves ? { allowedShelves: shelves } : {}),
      ...(input.showReviews === undefined
        ? {}
        : { showReviews: input.showReviews }),
      ...(input.showStats === undefined ? {} : { showStats: input.showStats }),
      ...(input.theme ? { defaultTheme: input.theme } : {}),
      ...(input.layout ? { defaultLayout: input.layout } : {}),
    };
    const created = current
      ? await this.repository.updateWidget(
          this.authUserId,
          current.widgetId,
          update,
        )
      : await this.repository.createWidget(this.authUserId, update);
    if (!created)
      throw new Error("No matching widget was found for this account.");
    return {
      widgetId: created.widgetId,
      enabled: created.enabled,
      shelves: created.allowedShelves,
      theme: created.defaultTheme,
      layout: created.defaultLayout,
      showReviews: created.showReviews,
      showStats: created.showStats,
      snippets: widgetSnippets({
        baseUrl: publicBaseUrl(),
        ...(created.enabled
          ? { widgetId: created.widgetId }
          : { publicUserId: profile.goodreadsUserId }),
        shelf: created.allowedShelves[0] ?? "currently-reading",
        layout: created.defaultLayout,
        theme: created.defaultTheme,
        limit: input.limit ?? 6,
        showStats: created.showStats,
        sharesYear: sharesYear(created),
      }),
    };
  }

  async deleteAccount() {
    await this.repository.deleteUser(this.authUserId);
    return {
      deleted: true,
      message:
        "Stored Goodreads credentials, imported books, the login user, sessions, and OAuth grants were permanently deleted. Remove this connection in your MCP client.",
    };
  }

  /**
   * Returns false when the shelf was imported within the cache window, so the
   * stored rows are already current and nothing was fetched or written.
   */
  private async refreshShelf(shelf: string): Promise<boolean> {
    const profile = await this.repository.profile(this.authUserId);
    if (!profile)
      throw new Error("Connect a Goodreads account before using this tool.");
    const cacheKey = shelfCacheKey(
      this.authUserId,
      profile.goodreadsUserId,
      shelf,
    );
    if (await this.repository.shelfIsFresh(cacheKey)) return false;
    const books = await fetchShelf(
      profile.goodreadsUserId,
      decryptCredential(profile.encryptedRssKey),
      shelf,
    );
    await this.repository.importBooks(this.authUserId, books);
    // Marked fresh only after the import, so a failed import is retried.
    await this.repository.cacheShelf(cacheKey, books);
    return true;
  }
}

function message(error: unknown): string {
  return clientFacingMessage(error, "Live RSS refresh failed.");
}

function monthsBetween(first: string, last: string): number {
  const start = new Date(first);
  const end = new Date(last);
  if (Number.isNaN(start.valueOf()) || Number.isNaN(end.valueOf())) return 0;
  return Math.max(
    1,
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      end.getUTCMonth() -
      start.getUTCMonth() +
      1,
  );
}
