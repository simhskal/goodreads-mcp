import { describe, expect, it } from "vitest";
import {
  buildPayload,
  buildPreview,
  isShelfAllowed,
  isWidgetId,
  parseWidgetQuery,
  parseYear,
  toCoreBook,
  toPublicBook,
  widgetHeaders,
  WidgetRequestError,
} from "../src/widget.js";

const query = parseWidgetQuery(new URLSearchParams());

describe("widget query parsing", () => {
  it("uses safe defaults", () => {
    expect(query).toEqual({
      shelf: "currently-reading",
      limit: 12,
      theme: "editorial",
      layout: "shelf",
    });
  });

  it("clamps limits and rejects hostile input", () => {
    expect(parseWidgetQuery(new URLSearchParams("limit=500")).limit).toBe(100);
    expect(() =>
      parseWidgetQuery(new URLSearchParams("shelf=read%20drop")),
    ).toThrow(WidgetRequestError);
    expect(() => parseWidgetQuery(new URLSearchParams("limit=-2"))).toThrow(
      WidgetRequestError,
    );
  });

  it("falls back on unknown themes and layouts", () => {
    const parsed = parseWidgetQuery(
      new URLSearchParams("theme=neon&layout=hologram"),
    );
    expect(parsed.theme).toBe("editorial");
    expect(parsed.layout).toBe("shelf");
  });

  it("accepts a configured default theme", () => {
    const parsed = parseWidgetQuery(new URLSearchParams(), {
      theme: "dark",
      layout: "grid",
    });
    expect(parsed.theme).toBe("dark");
    expect(parsed.layout).toBe("grid");
  });

  it("validates ids and years", () => {
    expect(isWidgetId("w_abcdefghijklmnopqrstuvwx")).toBe(true);
    expect(isWidgetId("abcdefghijklmnopqrstuvwx")).toBe(false);
    expect(parseYear("2026")).toBe(2026);
    expect(parseYear(null)).toBeUndefined();
    expect(() => parseYear("26")).toThrow(WidgetRequestError);
  });
});

describe("public book projection", () => {
  const stored = {
    goodreadsId: "7",
    title: "A Book",
    author: "Ada",
    isbn13: "9781234567890",
    shelf: "read",
    shelves: ["read", "favorites"],
    rating: 5,
    dateRead: "2026-01-02",
    pages: 320,
    review: "Private notes",
    source: "csv" as const,
  };

  it("whitelists fields and hides reviews by default", () => {
    const book = toPublicBook(stored);
    expect(book).toMatchObject({
      title: "A Book",
      author: "Ada",
      isbn13: "9781234567890",
      rating: 5,
      pages: 320,
    });
    expect(book).not.toHaveProperty("review");
    expect(book).not.toHaveProperty("goodreadsId");
    expect(book).not.toHaveProperty("shelves");
    expect(book).not.toHaveProperty("source");
  });

  it("includes reviews only when explicitly shared", () => {
    expect(toPublicBook(stored, { showReviews: true }).review).toBe(
      "Private notes",
    );
  });

  it("omits ratings when the widget disables them", () => {
    const book = toPublicBook(stored, { showRatings: false });
    expect(book).not.toHaveProperty("rating");
  });
});

describe("payloads", () => {
  const stored = {
    goodreadsId: "7",
    title: "Finished",
    author: "Ada",
    shelf: "read",
    dateRead: "2026-02-01",
    pages: 200,
    rating: 4,
    source: "csv" as const,
  };

  it("does not attach stats to the public payload", () => {
    const payload = buildPayload([stored], query);
    expect(payload.books).toHaveLength(1);
    expect(payload.stats).toBeUndefined();
    expect(payload.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("attaches stats to a widget payload", () => {
    const payload = buildPayload([stored], query, {
      widgetId: "w_abcdefghijklmnopqrstuvwx",
      showStats: true,
    });
    expect(payload.stats?.booksRead).toBe(1);
    expect(payload.stats?.pagesRead).toBe(200);
  });

  it("builds real stats and a brief for the preview", () => {
    const preview = buildPreview([stored], query, { year: 2026 });
    expect(preview.stats?.booksRead).toBe(1);
    expect(preview.stats?.averageRating).toBe(4);
    expect(preview.brief?.markdown).toContain("2026 Reading Brief");
  });

  it("keeps ratings out of the preview when the widget hides them", () => {
    const preview = buildPreview([stored], query, { showRatings: false });
    expect(preview.books[0]).not.toHaveProperty("rating");
    expect(preview.stats?.booksRead).toBe(1);
    expect(preview.stats?.averageRating).toBeUndefined();
    expect(preview.brief).toBeUndefined();
    expect(JSON.stringify(preview)).not.toContain("4/5");
  });

  it("drops stats and the brief from the preview when the widget hides them", () => {
    const preview = buildPreview([stored], query, { showStats: false });
    expect(preview.books[0]?.rating).toBe(4);
    expect(preview.stats).toBeUndefined();
    expect(preview.brief).toBeUndefined();
  });
});

describe("core book mapping", () => {
  it("maps stored books into the core shape", () => {
    expect(
      toCoreBook({
        goodreadsId: "9",
        title: "T",
        author: "A",
        shelf: "read",
        source: "rss",
      }),
    ).toMatchObject({ id: "9", goodreadsBookId: "9", source: "rss" });
  });
});

describe("shelf visibility", () => {
  it("shares only the standard shelves when none are listed", () => {
    for (const shelf of ["read", "currently-reading", "to-read", "favorites"]) {
      expect(isShelfAllowed({ allowedShelves: [] }, shelf)).toBe(true);
    }
    expect(isShelfAllowed({ allowedShelves: [] }, "sci-fi")).toBe(false);
    expect(isShelfAllowed({ allowedShelves: [] }, "x7f3k9")).toBe(false);
  });

  it("limits sharing to listed shelves", () => {
    expect(isShelfAllowed({ allowedShelves: ["read"] }, "read")).toBe(true);
    expect(isShelfAllowed({ allowedShelves: ["read"] }, "to-read")).toBe(false);
  });
});

describe("response headers", () => {
  it("sets a short CDN cache and open CORS", () => {
    const headers = widgetHeaders();
    expect(headers["access-control-allow-origin"]).toBe("*");
    expect(headers["cache-control"]).toBe(
      "public, s-maxage=60, stale-while-revalidate=60",
    );
  });

  it("answers preflight without touching the database", async () => {
    const { OPTIONS } = await import("../../../api/v1/preview.js");
    const response = OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });
});
