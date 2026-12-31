import {
  getDatabase,
  guardAbuse,
  LibraryRepository,
  parseStackYear,
  publicBaseUrl,
  sharedYear,
  stackedPage,
  WIDGET_CACHE_CONTROL,
  WidgetRequestError,
} from "../../packages/server-vercel/src/index.js";

/** Serves /stacked/<widget id>. The page without an id is a static file. */
export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return limited;

  const url = new URL(request.url);
  const widgetId = requestedWidget(url);
  const baseUrl = publicBaseUrl();
  try {
    const shared = await sharedYear(
      new LibraryRepository(getDatabase()),
      widgetId,
      parseStackYear(url.searchParams.get("year")),
    );
    return page(await stackedPage({ baseUrl, widgetId, shared }));
  } catch (error) {
    const known = error instanceof WidgetRequestError;
    if (!known) {
      console.error(
        "Stacked page failed:",
        error instanceof Error ? error.message : "unknown",
      );
    }
    return page(
      await stackedPage({
        baseUrl,
        error: known ? error.message : "This stack is unavailable right now.",
      }),
      known ? error.status : 502,
    );
  }
}

/** Behind the rewrite a function may see the public path or this file's own. */
function requestedWidget(url: URL): string {
  const [, fromPath] = /^\/stacked\/([^/]+)\/?$/.exec(url.pathname) ?? [];
  return fromPath ?? url.searchParams.get("widget") ?? "";
}

function page(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": status === 200 ? WIDGET_CACHE_CONTROL : "no-store",
    },
  });
}
