import {
  CARD_THEMES,
  getDatabase,
  guardAbuse,
  isGoodreadsUserId,
  isShelfAllowed,
  isWidgetId,
  LibraryRepository,
  publicShelfBooks,
  renderCardSvg,
  WidgetRequestError,
  widgetShelfBooks,
  withWidgetCors,
  type CardTheme,
  type StoredBook,
} from "../../packages/server-vercel/src/index.js";

const CARD_CACHE = "public, s-maxage=900, stale-while-revalidate=3600";
const SHELF_LABELS: Record<string, string> = {
  "currently-reading": "Currently reading",
  read: "Recently read",
  "to-read": "To read",
};

export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return withWidgetCors(limited);

  const url = new URL(request.url);
  const theme = parseTheme(url.searchParams.get("theme"));
  const shelf = (url.searchParams.get("shelf") ?? "currently-reading").trim();
  const rawLimit = Number(url.searchParams.get("limit") ?? 4);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), 5)
    : 4;

  // A README shows a broken image for a non-2xx response, so every expected
  // failure renders a readable card instead.
  const card = (message: string) =>
    cardResponse(
      renderCardSvg({ title: "Goodreads", books: [], theme, message }),
    );

  try {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(shelf)) {
      return card("That shelf name is not valid.");
    }

    const userId = (url.searchParams.get("user") ?? "").trim();
    const widgetId = (url.searchParams.get("widget") ?? "").trim();
    if (!userId && !widgetId) {
      return card("Add ?user=<goodreads id> to this card.");
    }

    const repository = new LibraryRepository(getDatabase());
    let books: StoredBook[];
    if (widgetId) {
      if (!isWidgetId(widgetId)) return card("That widget id is not valid.");
      const config = await repository.enabledWidgetWithProfile(widgetId);
      if (!config) return card("This widget is not shared.");
      if (!isShelfAllowed(config, shelf)) {
        return card("That shelf is not shared.");
      }
      books = await widgetShelfBooks(
        repository,
        config.authUserId,
        shelf,
        limit,
      );
    } else {
      if (!isGoodreadsUserId(userId)) {
        return card("Use a numeric Goodreads user id.");
      }
      books = await publicShelfBooks(repository, userId, shelf, limit);
    }

    return cardResponse(
      renderCardSvg({
        title: SHELF_LABELS[shelf] ?? titleFromShelf(shelf),
        theme,
        books: books.map((book) => ({
          title: book.title,
          author: book.author,
          ...(book.rating === undefined ? {} : { rating: book.rating }),
        })),
        message: "No books on this shelf yet.",
      }),
    );
  } catch (error) {
    if (error instanceof WidgetRequestError) return card(error.message);
    console.error(
      "Card request failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return card("This shelf is unavailable right now.");
  }
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, HEAD, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400",
    },
  });
}

function cardResponse(svg: string): Response {
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": CARD_CACHE,
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

function parseTheme(value: string | null): CardTheme {
  return CARD_THEMES.includes(value as CardTheme)
    ? (value as CardTheme)
    : "editorial";
}

function titleFromShelf(shelf: string): string {
  return shelf
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
