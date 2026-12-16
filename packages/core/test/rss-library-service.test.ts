import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  GoodreadsRssLibraryService,
  createLibrary,
  parseGoodreadsCsv,
  parseGoodreadsRss,
  searchLibrary,
} from "../src/index.js";

const fixture = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures/library-export.csv"),
  "utf8",
);
const imported = parseGoodreadsCsv(fixture);

const rss = `<?xml version="1.0"?><rss><channel><item>
  <title>The Paper Lantern</title><author_name>Mina Cole</author_name>
  <book_id>1001</book_id><isbn>123456789X</isbn>
  <user_rating>4</user_rating>
  <user_shelves>night-reads, favorites</user_shelves>
  <user_review>Shorter live review</user_review>
</item><item>
  <title>Unrated</title><author_name>Ada</author_name>
  <book_id>55</book_id><user_rating>0</user_rating>
  <user_shelves>summer picks</user_shelves>
</item></channel></rss>`;

describe("RSS shelf names", () => {
  it("keeps custom shelves and omits an unrated zero", () => {
    const books = parseGoodreadsRss(rss, "read");
    expect(books[0]).toMatchObject({
      shelf: "read",
      shelves: ["read", "night-reads", "favorites"],
      rating: 4,
    });
    expect(books[1]?.rating).toBeUndefined();
    expect(books[1]?.shelves).toEqual(["read", "summer-picks"]);
    expect(searchLibrary(createLibrary(books), "summer-picks")).toHaveLength(1);
  });
});

describe("GoodreadsRssLibraryService", () => {
  it("links to the connected shelf without publishing a feed key", async () => {
    const service = new GoodreadsRssLibraryService({
      userId: "12345",
      rssKey: "invented-key",
      hostedBaseUrl: "https://example.com",
    });
    const snippets = await service.getWidgetSnippet({
      shelf: "read",
      theme: "dark",
    });
    for (const snippet of [
      snippets.html,
      snippets.react,
      snippets.svgMarkdown,
    ]) {
      expect(snippet).toContain(
        "https://www.goodreads.com/review/list/12345?shelf=read",
      );
    }
    expect(JSON.stringify(snippets)).not.toContain("invented-key");
    expect(snippets.jsonUrl).toBeUndefined();
    expect(snippets.nextStep).toContain("https://example.com/connect");
  });

  it("prefers an enabled widget id over the public profile", async () => {
    const service = new GoodreadsRssLibraryService({
      userId: "12345",
      widgetId: "w_abcdefghijklmnopqrstuvwx",
      hostedBaseUrl: "https://example.com",
    });
    const snippets = await service.getWidgetSnippet({
      shelf: "read",
      theme: "dark",
    });
    expect(JSON.stringify(snippets)).not.toContain("12345");
    expect(snippets.html).toContain('shelf="read"');
    expect(snippets.html).toContain('theme="dark"');
    expect(snippets.html).toContain(
      "https://example.com/sdk/v1/goodreads-shelf.js",
    );
    expect(snippets.svgMarkdown).toContain(
      "/api/v1/card.svg?widget=w_abcdefghijklmnopqrstuvwx",
    );
  });

  it("builds widget snippets from a CSV-only library", async () => {
    const service = new GoodreadsRssLibraryService({ books: imported });
    const snippets = await service.getWidgetSnippet({});
    expect(snippets.nextStep).toContain("/connect");
  });

  it("returns a not-found result without calling Open Library", async () => {
    const fetcher = vi.fn();
    const service = new GoodreadsRssLibraryService({
      books: imported,
      fetch: fetcher,
    });

    await expect(
      service.getBook({ title: "Not In This Library" }),
    ).resolves.toEqual({ found: false });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns the library book when Open Library has no record", async () => {
    const fetcher = vi.fn(async () => new Response("{}"));
    const service = new GoodreadsRssLibraryService({
      books: imported,
      fetch: fetcher,
    });

    await expect(
      service.getBook({ title: "The Paper Lantern" }),
    ).resolves.toMatchObject({
      title: "The Paper Lantern",
      isbn13: "9781234567890",
      shelves: ["read", "favorites", "night-reads"],
      review: expect.stringContaining("Loved the ending"),
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("falls back to the CSV library when shelf RSS fails", async () => {
    const fetcher = vi.fn(async () => new Response("missing", { status: 404 }));
    const service = new GoodreadsRssLibraryService({
      userId: "12345678",
      rssKey: "not-a-real-key",
      books: imported,
      fetch: fetcher,
    });

    await expect(service.listShelves()).resolves.toContain("night-reads");
    await expect(service.getReadingList("summer-picks", 10)).resolves.toEqual([
      expect.objectContaining({ title: "Current Tide" }),
    ]);
    await expect(service.searchLibrary("book-club", 10)).resolves.toEqual([
      expect.objectContaining({ title: "Shelf Club Notes" }),
    ]);
    expect(fetcher).toHaveBeenCalled();
  });

  it("keeps the CSV review when a live RSS row is fresher", async () => {
    const fetcher = vi.fn(async () => new Response(rss));
    const service = new GoodreadsRssLibraryService({
      userId: "12345678",
      books: imported,
      fetch: fetcher,
    });

    await expect(
      service.getBook({ title: "The Paper Lantern" }),
    ).resolves.toMatchObject({
      rating: 4,
      review: expect.stringContaining("Loved the ending"),
      source: "csv",
    });
  });

  it("still reports an RSS failure when no CSV is loaded", async () => {
    const fetcher = vi.fn(async () => new Response("missing", { status: 404 }));
    const service = new GoodreadsRssLibraryService({
      userId: "12345678",
      fetch: fetcher,
    });

    await expect(service.listShelves()).rejects.toThrow(
      "Goodreads RSS request failed (404)",
    );
  });
});
