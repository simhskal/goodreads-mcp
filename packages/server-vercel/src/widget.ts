import {
  createLibrary,
  readingBrief,
  readingStats,
  type Book,
} from "@organized-chaos/goodreads-mcp-core";
import { LibraryRepository } from "./repository.js";
import { StoredLibraryService } from "./library-service.js";
import type { StoredBook, WidgetConfig } from "./types.js";

export const WIDGET_THEMES = [
  "editorial",
  "dark",
  "minimal",
  "spines",
] as const;
export type WidgetTheme = (typeof WIDGET_THEMES)[number];

export const WIDGET_LAYOUTS = [
  "shelf",
  "currently-reading",
  "grid",
  "strip",
] as const;
export type WidgetLayout = (typeof WIDGET_LAYOUTS)[number];

export const WIDGET_LIMIT_MAX = 100;
/**
 * Short enough that disabling or rotating a widget takes effect within about
 * two minutes at the CDN (max-age plus stale window).
 */
export const WIDGET_CACHE_SECONDS = 60;
export const WIDGET_CACHE_CONTROL = `public, s-maxage=${WIDGET_CACHE_SECONDS}, stale-while-revalidate=${WIDGET_CACHE_SECONDS}`;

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

const WIDGET_ID = /^w_[A-Za-z0-9_-]{20,64}$/;
const SHELF = /^[A-Za-z0-9_-]{1,64}$/;
const YEAR = /^\d{4}$/;

export interface PublicBook {
  title: string;
  author: string;
  isbn?: string;
  isbn13?: string;
  coverUrl?: string;
  goodreadsUrl?: string;
  rating?: number;
  averageRating?: number;
  dateRead?: string;
  pages?: number;
  yearPublished?: number;
  review?: string;
}

export interface WidgetQuery {
  shelf: string;
  limit: number;
  theme: WidgetTheme;
  layout: WidgetLayout;
}

export interface WidgetPayload {
  widgetId?: string;
  shelf: string;
  theme: WidgetTheme;
  layout: WidgetLayout;
  books: PublicBook[];
  stats?: ReturnType<typeof readingStats>;
  generatedAt: string;
}

export interface PreviewPayload extends WidgetPayload {
  brief?: { markdown: string; title: string };
}

export interface WidgetResponseOptions {
  theme?: string;
  layout?: string;
  limit?: string;
  shelf?: string;
  showReviews?: boolean;
}

export class WidgetRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function isWidgetId(value: string): boolean {
  return WIDGET_ID.test(value);
}

export function parseWidgetQuery(
  searchParams: URLSearchParams,
  defaults: { theme?: string; layout?: string } = {},
): WidgetQuery {
  const shelf = (searchParams.get("shelf") ?? "currently-reading").trim();
  if (!SHELF.test(shelf)) {
    throw new WidgetRequestError("That shelf name is not valid.", 400);
  }

  const rawLimit = Number(searchParams.get("limit") ?? 12);
  if (!Number.isFinite(rawLimit) || rawLimit < 1) {
    throw new WidgetRequestError("limit must be a positive number.", 400);
  }
  const limit = Math.min(Math.trunc(rawLimit), WIDGET_LIMIT_MAX);

  const theme = pick(
    searchParams.get("theme") ?? defaults.theme,
    WIDGET_THEMES,
    "editorial",
  );
  const layout = pick(
    searchParams.get("layout") ?? defaults.layout,
    WIDGET_LAYOUTS,
    "shelf",
  );
  return { shelf, limit, theme, layout };
}

export function parseYear(value: string | null): number | undefined {
  if (!value) return undefined;
  if (!YEAR.test(value)) {
    throw new WidgetRequestError("year must be four digits.", 400);
  }
  return Number(value);
}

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

/**
 * Whitelists the fields a public response may carry. Account ids, RSS keys,
 * and cached source rows never leave this boundary.
 */
export function toPublicBook(
  book: StoredBook,
  options: { showRatings?: boolean; showReviews?: boolean } = {},
): PublicBook {
  const out: PublicBook = { title: book.title, author: book.author };
  assign(out, "isbn", book.isbn);
  assign(out, "isbn13", book.isbn13);
  assign(out, "coverUrl", book.coverUrl);
  assign(out, "goodreadsUrl", book.goodreadsUrl);
  if (options.showRatings !== false) {
    assign(out, "rating", book.rating);
    assign(out, "averageRating", book.averageRating);
  }
  assign(out, "dateRead", book.dateRead);
  assign(out, "pages", book.pages);
  assign(out, "yearPublished", book.yearPublished);
  if (options.showReviews) assign(out, "review", book.review);
  return out;
}

export async function widgetShelfBooks(
  repository: LibraryRepository,
  authUserId: string,
  shelf: string,
  limit: number,
): Promise<StoredBook[]> {
  const result = (await new StoredLibraryService(
    repository,
    authUserId,
  ).getReadingList(shelf, limit)) as
    StoredBook[] | { books: StoredBook[] } | undefined;
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.books)) return result.books;
  return [];
}

export function buildPayload(
  books: StoredBook[],
  query: WidgetQuery,
  options: {
    widgetId?: string;
    showRatings?: boolean;
    showReviews?: boolean;
    showStats?: boolean;
  } = {},
): WidgetPayload {
  const payload: WidgetPayload = {
    ...(options.widgetId ? { widgetId: options.widgetId } : {}),
    shelf: query.shelf,
    theme: query.theme,
    layout: query.layout,
    books: books.map((book) =>
      toPublicBook(book, {
        showRatings: options.showRatings,
        showReviews: options.showReviews,
      }),
    ),
    generatedAt: new Date().toISOString(),
  };
  if (options.showStats !== false && options.widgetId) {
    payload.stats = readingStats(createLibrary(books.map(toCoreBook)));
  }
  return payload;
}

/**
 * Honors the widget's privacy settings: hidden stats drop stats and the brief;
 * hidden ratings drop ratings from books and stats, and drop the brief, which
 * lists favorites by rating.
 */
export function buildPreview(
  books: StoredBook[],
  query: WidgetQuery,
  options: { year?: number; showRatings?: boolean; showStats?: boolean } = {},
): PreviewPayload {
  const payload: PreviewPayload = buildPayload(books, query, {
    showRatings: options.showRatings,
  });
  if (options.showStats === false) return payload;

  const showRatings = options.showRatings !== false;
  const visible = showRatings
    ? books
    : books.map(
        ({ rating: _rating, averageRating: _average, ...book }) => book,
      );
  const library = createLibrary(visible.map(toCoreBook));
  payload.stats = readingStats(library, options.year);
  if (showRatings) {
    const brief = readingBrief(library, options.year);
    payload.brief = { markdown: brief.markdown, title: brief.title };
  }
  return payload;
}

export function toCoreBook(book: StoredBook): Book {
  return {
    id:
      book.goodreadsId ??
      book.isbn13 ??
      book.isbn ??
      `${book.title}\0${book.author}`.toLowerCase(),
    title: book.title,
    author: book.author,
    ...(book.isbn ? { isbn: book.isbn } : {}),
    ...(book.isbn13 ? { isbn13: book.isbn13 } : {}),
    ...(book.goodreadsId ? { goodreadsBookId: book.goodreadsId } : {}),
    ...(book.coverUrl ? { coverUrl: book.coverUrl } : {}),
    ...(book.goodreadsUrl ? { goodreadsUrl: book.goodreadsUrl } : {}),
    shelf: book.shelf,
    ...(book.shelves ? { shelves: book.shelves } : {}),
    ...(book.rating === undefined ? {} : { rating: book.rating }),
    ...(book.averageRating === undefined
      ? {}
      : { averageRating: book.averageRating }),
    ...(book.dateRead ? { dateRead: book.dateRead } : {}),
    ...(book.dateAdded ? { dateAdded: book.dateAdded } : {}),
    ...(book.review ? { review: book.review } : {}),
    ...(book.pages === undefined ? {} : { pages: book.pages }),
    ...(book.yearPublished === undefined
      ? {}
      : { yearPublished: book.yearPublished }),
    source: book.source,
  };
}

export function widgetHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, HEAD, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    "cache-control": WIDGET_CACHE_CONTROL,
    "x-content-type-options": "nosniff",
  };
}

export function widgetJson(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: { ...widgetHeaders(), ...headers },
  });
}

export function widgetError(message: string, status: number): Response {
  return widgetJson({ error: message }, status, {
    "cache-control": "no-store",
  });
}

export function widgetPreflight(): Response {
  return new Response(null, { status: 204, headers: widgetHeaders() });
}

/**
 * Rate-limit responses come from shared middleware without CORS headers.
 * Browser embeds must still be able to read the 429.
 */
export function withWidgetCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, HEAD, OPTIONS");
  headers.set("access-control-allow-headers", "content-type");
  headers.set("x-content-type-options", "nosniff");
  return new Response(response.body, {
    status: response.status,
    headers,
  });
}

export function widgetFailure(error: unknown): Response {
  if (error instanceof WidgetRequestError) {
    return widgetError(error.message, error.status);
  }
  const message = error instanceof Error ? error.message : "";
  if (/DATABASE_URL is required/.test(message)) {
    return widgetError("The widget service is not configured.", 503);
  }
  console.error(
    "Widget request failed:",
    error instanceof Error ? error.message : "unknown",
  );
  return widgetError("Could not load this shelf.", 502);
}

function pick<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function assign<K extends keyof PublicBook>(
  target: PublicBook,
  key: K,
  value: PublicBook[K] | undefined,
): void {
  if (value !== undefined) target[key] = value;
}
