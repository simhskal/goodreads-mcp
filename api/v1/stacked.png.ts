import {
  demoYear,
  getDatabase,
  guardAbuse,
  LibraryRepository,
  parseStackYear,
  publicBaseUrl,
  sharedYear,
  stackedPng,
  WIDGET_CACHE_CONTROL,
  widgetFailure,
  withWidgetCors,
} from "../../packages/server-vercel/src/index.js";

const DAY_SECONDS = 86_400;

/** Link preview for a shared stack, or for the demo without a widget id. */
export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return withWidgetCors(limited);
  try {
    const url = new URL(request.url);
    const widgetId = url.searchParams.get("widget");
    const shared = widgetId
      ? await sharedYear(
          new LibraryRepository(getDatabase()),
          widgetId,
          parseStackYear(url.searchParams.get("year")),
        )
      : demoYear();
    const site = `${new URL(publicBaseUrl()).host}/stacked`;
    return new Response(await stackedPng(shared, site), {
      headers: {
        "content-type": "image/png",
        "cache-control": widgetId
          ? WIDGET_CACHE_CONTROL
          : `public, s-maxage=${DAY_SECONDS}`,
        "access-control-allow-origin": "*",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return widgetFailure(error);
  }
}
