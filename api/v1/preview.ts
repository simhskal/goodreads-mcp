import {
  buildPreview,
  getDatabase,
  guardAbuse,
  isShelfAllowed,
  isWidgetId,
  LibraryRepository,
  parseWidgetQuery,
  parseYear,
  WidgetRequestError,
  widgetFailure,
  widgetJson,
  widgetPreflight,
  widgetShelfBooks,
  withWidgetCors,
} from "../../packages/server-vercel/src/index.js";

export function OPTIONS(): Response {
  return widgetPreflight();
}

/**
 * Backs the landing page's live preview and prompt simulator. It returns the
 * same computed facts the MCP tools return, so the page never fakes output.
 */
export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return withWidgetCors(limited);
  try {
    const url = new URL(request.url);
    // Goodreads serves shelf RSS only with the owner's feed key, so previews
    // read through a widget id; the key stays encrypted on this server.
    const widgetId = (url.searchParams.get("widget") ?? "").trim();
    if (!widgetId) {
      throw new WidgetRequestError("Provide a widget id from /connect.", 400);
    }
    if (!isWidgetId(widgetId)) {
      throw new WidgetRequestError("This widget id is not valid.", 400);
    }

    const repository = new LibraryRepository(getDatabase());
    const config = await repository.enabledWidgetWithProfile(widgetId);
    if (!config) {
      throw new WidgetRequestError("This widget is not available.", 404);
    }
    const query = parseWidgetQuery(url.searchParams, {
      theme: config.defaultTheme,
      layout: config.defaultLayout,
    });
    if (!isShelfAllowed(config, query.shelf)) {
      throw new WidgetRequestError("That shelf is not shared.", 404);
    }
    const books = await widgetShelfBooks(
      repository,
      config.authUserId,
      query.shelf,
      query.limit,
    );

    return widgetJson(
      buildPreview(books, query, {
        year: parseYear(url.searchParams.get("year")),
        showRatings: config.showRatings,
        showStats: config.showStats,
      }),
    );
  } catch (error) {
    return widgetFailure(error);
  }
}
