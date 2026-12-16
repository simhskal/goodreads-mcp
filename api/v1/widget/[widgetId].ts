import {
  buildPayload,
  getDatabase,
  guardAbuse,
  isShelfAllowed,
  isWidgetId,
  LibraryRepository,
  parseWidgetQuery,
  WidgetRequestError,
  widgetFailure,
  widgetJson,
  widgetPreflight,
  widgetShelfBooks,
  withWidgetCors,
} from "../../../packages/server-vercel/src/index.js";

export function OPTIONS(): Response {
  return widgetPreflight();
}

export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return withWidgetCors(limited);
  try {
    const url = new URL(request.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const widgetId = segments[segments.length - 1] ?? "";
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
      config.showReviews,
    );
    return widgetJson(
      buildPayload(books, query, {
        widgetId: config.widgetId,
        showRatings: config.showRatings,
        showReviews: config.showReviews,
        showStats: config.showStats,
      }),
    );
  } catch (error) {
    return widgetFailure(error);
  }
}
