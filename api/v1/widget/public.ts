import {
  buildPayload,
  guardAbuse,
  isGoodreadsUserId,
  LibraryRepository,
  getDatabase,
  parseWidgetQuery,
  publicShelfBooks,
  WidgetRequestError,
  widgetFailure,
  widgetJson,
  widgetPreflight,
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
    const userId = (url.searchParams.get("user") ?? "").trim();
    if (!isGoodreadsUserId(userId)) {
      throw new WidgetRequestError("Provide a numeric Goodreads user id.", 400);
    }
    const query = parseWidgetQuery(url.searchParams);
    const repository = new LibraryRepository(getDatabase());
    const books = await publicShelfBooks(
      repository,
      userId,
      query.shelf,
      query.limit,
    );
    return widgetJson(buildPayload(books, query));
  } catch (error) {
    return widgetFailure(error);
  }
}
