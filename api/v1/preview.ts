import {
  buildPreview,
  getDatabase,
  guardAbuse,
  isGoodreadsUserId,
  isShelfAllowed,
  isWidgetId,
  LibraryRepository,
  parseWidgetQuery,
  parseYear,
  publicShelfBooks,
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
    const userId = (url.searchParams.get("user") ?? "").trim();
    const widgetId = (url.searchParams.get("widget") ?? "").trim();
    if (!userId && !widgetId) {
      throw new WidgetRequestError(
        "Provide a Goodreads user id or a widget id.",
        400,
      );
    }

    const repository = new LibraryRepository(getDatabase());
    let books;
    let query;
    if (widgetId) {
      if (!isWidgetId(widgetId)) {
        throw new WidgetRequestError("This widget id is not valid.", 400);
      }
      const config = await repository.enabledWidgetWithProfile(widgetId);
      if (!config) {
        throw new WidgetRequestError("This widget is not available.", 404);
      }
      query = parseWidgetQuery(url.searchParams, {
        theme: config.defaultTheme,
        layout: config.defaultLayout,
      });
      if (!isShelfAllowed(config, query.shelf)) {
        throw new WidgetRequestError("That shelf is not shared.", 403);
      }
      books = await widgetShelfBooks(
        repository,
        config.authUserId,
        query.shelf,
        query.limit,
      );
    } else {
      if (!isGoodreadsUserId(userId)) {
        throw new WidgetRequestError(
          "Provide a numeric Goodreads user id.",
          400,
        );
      }
      query = parseWidgetQuery(url.searchParams);
      books = await publicShelfBooks(
        repository,
        userId,
        query.shelf,
        query.limit,
      );
    }

    return widgetJson(
      buildPreview(books, query, parseYear(url.searchParams.get("year"))),
    );
  } catch (error) {
    return widgetFailure(error);
  }
}
