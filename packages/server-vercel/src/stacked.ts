import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, renderStackImage } from "../../stacked/src/art.js";
import { demoBooks } from "../../stacked/src/demo.js";
import {
  buildStack,
  defaultStackYear,
  type StackBook,
} from "../../stacked/src/stack.js";
import { escapeHtml } from "./html.js";
import { StoredLibraryService, type YearInBooks } from "./library-service.js";
import type { LibraryRepository } from "./repository.js";
import { sharesYear } from "./widget-shelves.js";
import { isWidgetId, WidgetRequestError } from "./widget.js";

const TEMPLATE = new URL("../../../public/stacked/index.html", import.meta.url);
const FONT_FILES = ["literata-semibold.ttf", "im-fell-english.ttf"].map(
  (name) =>
    fileURLToPath(new URL(`../../stacked/assets/${name}`, import.meta.url)),
);
const HEAD = /<!-- share:start -->[\s\S]*?<!-- share:end -->/;
const DATA = /(<script id="stack-data" type="application\/json">)(<\/script>)/;

export function parseStackYear(value: string | null): number | undefined {
  if (!value) return undefined;
  if (!/^[1-9]\d{3}$/.test(value)) {
    throw new WidgetRequestError("year must be four digits.", 400);
  }
  return Number(value);
}

/**
 * The owner's year, reduced to what their widget settings allow in public.
 * Hidden totals or an unshared read shelf look the same as no widget at all.
 */
export async function sharedYear(
  repository: LibraryRepository,
  widgetId: string,
  year?: number,
): Promise<YearInBooks> {
  const config = isWidgetId(widgetId)
    ? await repository.enabledWidgetWithProfile(widgetId)
    : null;
  if (!config || !sharesYear(config)) {
    throw new WidgetRequestError("This stack is not shared.", 404);
  }
  const shared = await new StoredLibraryService(
    repository,
    config.authUserId,
  ).yearInBooks(year);
  return config.showRatings === false
    ? { ...shared, books: shared.books.map(withoutRatings) }
    : shared;
}

export function demoYear(now = new Date()): YearInBooks {
  const year = defaultStackYear([], now);
  return { year, years: [year], partial: false, books: demoBooks(year) };
}

export interface StackedPageInput {
  baseUrl: string;
  widgetId?: string;
  shared?: YearInBooks;
  /** Shown instead of a stack. */
  error?: string;
}

/** The static page with one reader's year and link preview filled in. */
export async function stackedPage(input: StackedPageInput): Promise<string> {
  const template = await readFile(TEMPLATE, "utf8");
  const data = input.shared
    ? { ...input.shared, widgetId: input.widgetId }
    : { error: input.error };
  return (
    template
      // Replacer functions, because titles may contain "$&".
      .replace(HEAD, () => shareTags(input))
      .replace(DATA, (_, open, close) => `${open}${safeJson(data)}${close}`)
  );
}

export async function stackedPng(
  shared: YearInBooks,
  site: string,
): Promise<Uint8Array<ArrayBuffer>> {
  // Loaded on demand: only this route needs the native module.
  const { Resvg } = await import("@resvg/resvg-js");
  const svg = renderStackImage(buildStack(shared.books, shared.year), "og", {
    site,
  });
  const image = new Resvg(svg, {
    font: {
      loadSystemFonts: false,
      fontFiles: FONT_FILES,
      defaultFontFamily: "Literata",
    },
  })
    .render()
    .asPng();
  return new Uint8Array(image);
}

function shareTags({ baseUrl, widgetId, shared, error }: StackedPageInput) {
  // The link is a share link, not a listing: keep it out of search results.
  const robots = `<meta name="robots" content="noindex" />`;
  if (!shared || !widgetId) {
    return `${robots}<title>${escapeHtml(error ?? "Stacked")}</title>`;
  }
  const title = `${shared.year}, stacked.`;
  const text = describe(buildStack(shared.books, shared.year));
  const query = `year=${shared.year}`;
  const page = `${baseUrl}/stacked/${widgetId}?${query}`;
  const image = `${baseUrl}/api/v1/stacked.png?widget=${widgetId}&${query}`;
  const tags: Array<[string, string, string]> = [
    ["name", "description", text],
    ["property", "og:type", "website"],
    ["property", "og:title", title],
    ["property", "og:description", text],
    ["property", "og:url", page],
    ["property", "og:image", image],
    ["property", "og:image:width", "1200"],
    ["property", "og:image:height", "630"],
    ["property", "og:image:alt", text],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:image", image],
  ];
  return `${robots}<title>${escapeHtml(title)}</title>${tags
    .map(
      ([kind, key, value]) =>
        `<meta ${kind}="${key}" content="${escapeHtml(value)}" />`,
    )
    .join("")}`;
}

function withoutRatings({
  rating: _rating,
  averageRating: _average,
  ...book
}: StackBook): StackBook {
  return book;
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
