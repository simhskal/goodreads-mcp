import {
  CARD_THEMES,
  getDatabase,
  guardAbuse,
  isShelfAllowed,
  isWidgetId,
  LibraryRepository,
  renderCardSvg,
  WidgetRequestError,
  widgetShelfBooks,
  withWidgetCors,
  type CardTheme,
  type StoredBook,
  WIDGET_CACHE_CONTROL,
} from "../../packages/server-vercel/src/index.js";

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
  // failure renders a readable card instead. Failure cards are never cached,
  // so a fixed widget or shelf shows up on the next request.
  const card = (message: string) =>
    cardResponse(
      renderCardSvg({ title: "Goodreads", books: [], theme, message }),
      "no-store",
    );

  try {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(shelf)) {
      return card("That shelf name is not valid.");
    }

    const widgetId = (url.searchParams.get("widget") ?? "").trim();
    if (!widgetId) {
      return card("Add ?widget=<your widget id> from goodreads-mcp /connect.");
    }
    if (!isWidgetId(widgetId)) return card("That widget id is not valid.");

    const repository = new LibraryRepository(getDatabase());
    const config = await repository.enabledWidgetWithProfile(widgetId);
    if (!config) return card("This widget is not shared.");
    if (!isShelfAllowed(config, shelf)) {
      return card("That shelf is not shared.");
    }
    const books: StoredBook[] = await widgetShelfBooks(
      repository,
      config.authUserId,
      shelf,
      limit,
    );

    return cardResponse(
      renderCardSvg({
        title: SHELF_LABELS[shelf] ?? titleFromShelf(shelf),
        theme,
        books: books.map((book) => ({
          title: book.title,
          author: book.author,
          ...(book.rating === undefined || config.showRatings === false
            ? {}
            : { rating: book.rating }),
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

function cardResponse(
  svg: string,
  cacheControl = WIDGET_CACHE_CONTROL,
): Response {
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": cacheControl,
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
