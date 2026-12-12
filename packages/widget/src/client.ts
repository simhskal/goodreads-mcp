import type { FetchBookshelfOptions, BookshelfPayload } from "./types.js";

export const DEFAULT_BASE_URL = "https://goodreads-mcp-chi.vercel.app";

const WIDGET_ID = /^w_[A-Za-z0-9_-]{20,64}$/;

export function bookshelfUrl(options: FetchBookshelfOptions): string {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const widget = options.widget?.trim();
  // Goodreads serves shelf RSS only with the owner's feed key, so shelves load
  // through a widget id created at /connect, never a bare user id.
  if (!widget) throw new Error("Provide a widget id from /connect.");
  if (!WIDGET_ID.test(widget)) throw new Error("That widget id is not valid.");
  return `${baseUrl}/api/v1/widget/${encodeURIComponent(widget)}${querySuffix(options)}`;
}

/**
 * Server-safe: reads no globals at module scope and uses the platform fetch
 * only when it is called.
 */
export async function fetchBookshelf(
  options: FetchBookshelfOptions,
): Promise<BookshelfPayload> {
  const url = bookshelfUrl(options);
  const fetcher = options.fetch ?? globalThis.fetch;
  if (!fetcher) throw new Error("fetch is not available in this environment.");
  const response = await fetcher(url, {
    headers: { accept: "application/json" },
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) {
    const message =
      response.status === 404
        ? "This widget is not available."
        : "This shelf could not be loaded.";
    throw new Error(message);
  }
  const payload = (await response.json()) as BookshelfPayload;
  if (!Array.isArray(payload.books)) {
    throw new Error("This shelf could not be loaded.");
  }
  return payload;
}

function querySuffix(options: FetchBookshelfOptions): string {
  const params = new URLSearchParams();
  if (options.shelf) params.set("shelf", options.shelf);
  if (options.limit) params.set("limit", String(options.limit));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Loads a local sample shelf, so a widget can be previewed and configured
 * before anyone connects an account. The file carries a `books` array.
 */
export async function fetchDemoShelf(
  url: string,
  fetcher: typeof globalThis.fetch = globalThis.fetch,
): Promise<BookshelfPayload> {
  const response = await fetcher(url, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error("This sample shelf could not be loaded.");
  const data = (await response.json()) as { books?: unknown };
  if (!Array.isArray(data.books)) {
    throw new Error("This sample shelf could not be loaded.");
  }
  return {
    shelf: "demo",
    books: data.books as BookshelfPayload["books"],
    generatedAt: new Date().toISOString(),
  };
}
