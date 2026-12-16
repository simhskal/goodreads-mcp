import {
  clientFacingMessage,
  fetchOpenLibraryBook,
  widgetSnippets,
  type WidgetSnippetOptions,
} from "@organized-chaos/goodreads-mcp-core";
import { decryptCredential } from "./crypto.js";
import { LibraryRepository } from "./repository.js";
import { fetchShelf } from "./rss.js";
import { publicBaseUrl } from "./config.js";
import { isShelfAllowed } from "./widget-shelves.js";
import type { WidgetUpdate } from "./types.js";

export interface ConfigureWidgetInput extends WidgetSnippetOptions {
  enabled: boolean;
  shelves?: string[];
  showReviews?: boolean;
  showStats?: boolean;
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

  async getReadingList(shelf: string, limit: number) {
    const stored = await this.repository.list(this.authUserId, shelf, limit);
    if (stored.length >= limit) return stored;
    try {
      await this.refreshShelf(shelf);
      return (await this.repository.list(this.authUserId, shelf, limit)).slice(
        0,
        limit,
      );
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
    });
    if (!widget && snippets.nextStep) {
      snippets.nextStep +=
        " With account:write, you can also use configure_widget with enabled set to true and then request the snippet again.";
    }
    return snippets;
  }

  async configureWidget(input: ConfigureWidgetInput) {
    const profile = await this.repository.profile(this.authUserId);
    if (!profile) {
      throw new Error("Connect a Goodreads account before using this tool.");
    }
    const widgets = await this.repository.widgetsForUser(this.authUserId);
    const update: WidgetUpdate = {
      enabled: input.enabled,
      ...(input.shelves ? { allowedShelves: input.shelves } : {}),
      ...(input.showReviews === undefined
        ? {}
        : { showReviews: input.showReviews }),
      ...(input.showStats === undefined ? {} : { showStats: input.showStats }),
      ...(input.theme ? { defaultTheme: input.theme } : {}),
      ...(input.layout ? { defaultLayout: input.layout } : {}),
    };
    const current = widgets.find((widget) => widget.enabled) ?? widgets[0];
    const created = current
      ? await this.repository.updateWidget(
          this.authUserId,
          current.widgetId,
          update,
        )
      : await this.repository.createWidget(this.authUserId, update);
    if (!created) throw new Error("That widget could not be updated.");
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

  private async refreshShelf(shelf: string): Promise<void> {
    const profile = await this.repository.profile(this.authUserId);
    if (!profile)
      throw new Error("Connect a Goodreads account before using this tool.");
    await this.repository.importBooks(
      this.authUserId,
      await fetchShelf(
        this.repository,
        this.authUserId,
        profile.goodreadsUserId,
        decryptCredential(profile.encryptedRssKey),
        shelf,
      ),
    );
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
