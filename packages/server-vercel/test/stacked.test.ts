import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoredLibraryService } from "../src/library-service.js";
import { LibraryRepository, type Database } from "../src/repository.js";
import type { StoredBook, WidgetUpdate } from "../src/types.js";
import { WIDGET_CACHE_CONTROL } from "../src/widget.js";
import { resetTestDatabase } from "./postgres.js";

const harness = vi.hoisted(() => ({ db: undefined as Database | undefined }));

vi.mock("../src/db.js", () => ({
  getDatabase: () => harness.db,
  getPool: () => {
    throw new Error("The pool is not used in these tests.");
  },
}));

const ORIGIN = "https://books.example.com";
const READER = "reader-1";
let repository: LibraryRepository;

beforeEach(async () => {
  const opened = await resetTestDatabase();
  harness.db = opened.db;
  repository = new LibraryRepository(opened.db);
  await repository.saveProfile(
    READER,
    "1001",
    "https://www.goodreads.com/user/show/1001",
  );
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("Goodreads is down.");
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function book(id: string, over: Partial<StoredBook> = {}): StoredBook {
  return {
    goodreadsId: id,
    title: `Book ${id}`,
    author: "Ada Finch",
    shelf: "read",
    dateRead: "2026-04-05T00:00:00.000Z",
    pages: 300,
    rating: 5,
    averageRating: 3.5,
    source: "csv",
    ...over,
  };
}

async function widget(update: WidgetUpdate = {}): Promise<string> {
  const created = await repository.createWidget(READER, {
    enabled: true,
    allowedShelves: ["read"],
    ...update,
  });
  return created!.widgetId;
}

async function page(id: string, query = "") {
  const { GET } = await import("../../../api/v1/stacked.js");
  const response = await GET(
    new Request(`${ORIGIN}/api/v1/stacked?widget=${id}${query}`),
  );
  const html = await response.text();
  const json = /type="application\/json">(.*?)<\/script>/s.exec(html)![1]!;
  return { response, html, data: JSON.parse(json) };
}

describe("/stacked/<widget id>", () => {
  it("shows stored books when Goodreads is down", async () => {
    await repository.importBooks(READER, [
      book("1", { review: "Private thoughts" }),
      book("2", { shelf: "to-read" }),
      book("3", { dateRead: "2025-01-01T00:00:00.000Z" }),
    ]);
    const id = await widget();
    const { response, html, data } = await page(id, "&year=2026");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(WIDGET_CACHE_CONTROL);
    expect(data).toMatchObject({ year: 2026, years: [2026, 2025] });
    expect(data.books.map((entry: StoredBook) => entry.title)).toEqual([
      "Book 1",
    ]);
    expect(html).toContain(
      `content="${ORIGIN}/api/v1/stacked.png?widget=${id}&amp;year=2026"`,
    );
    expect(html).toContain('name="robots" content="noindex"');
    for (const secret of ["Private thoughts", READER, "1001"]) {
      expect(html).not.toContain(secret);
    }
  });

  it("finds the widget in the public path as well as the rewritten one", async () => {
    await repository.importBooks(READER, [book("1")]);
    const { GET } = await import("../../../api/v1/stacked.js");
    const url = `${ORIGIN}/stacked/${await widget()}?year=2026`;
    expect((await GET(new Request(url))).status).toBe(200);
  });

  it("cannot be broken out of by a title", async () => {
    await repository.importBooks(READER, [
      book("1", { title: "</script><b>$& $1" }),
    ]);
    const { html, data } = await page(await widget(), "&year=2026");
    expect(html).not.toContain("</script><b>");
    expect(data.books[0].title).toBe("</script><b>$& $1");
  });

  it("leaves out ratings the widget hides", async () => {
    await repository.importBooks(READER, [book("1")]);
    const { data } = await page(
      await widget({ showRatings: false }),
      "&year=2026",
    );
    expect(data.books[0]).not.toHaveProperty("rating");
    expect(data.books[0]).not.toHaveProperty("averageRating");
  });

  it.each<[string, WidgetUpdate]>([
    ["is disabled", { enabled: false }],
    ["hides totals", { showStats: false }],
    ["does not share the read shelf", { allowedShelves: ["to-read"] }],
  ])("is not found when the widget %s", async (_, update) => {
    await repository.importBooks(READER, [book("1")]);
    const { response, html, data } = await page(await widget(update));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(data).toEqual({ error: "This stack is not shared." });
    expect(html).not.toContain("Book 1");
  });

  it("rejects malformed ids and years", async () => {
    expect((await page("nope")).response.status).toBe(404);
    const id = await widget();
    expect((await page(id, "&year=26")).response.status).toBe(400);
  });

  it("opens no year beyond the newest 100 finished books", async () => {
    await repository.importBooks(READER, [
      ...Array.from({ length: 100 }, (_, index) => book(`n${index}`)),
      book("old", { dateRead: "2019-01-01T00:00:00.000Z" }),
    ]);
    const { data } = await page(await widget(), "&year=2019");
    expect(data).toMatchObject({ years: [2026], books: [] });
  });
});

describe("yearInBooks", () => {
  it("prefers live rows and never dates a book by its edition", async () => {
    await repository.importBooks(READER, [
      book("1", { yearPublished: 2004, rating: 2 }),
      book("1", { yearPublished: 1891, rating: 4, source: "rss" }),
    ]);
    const { books } = await new StoredLibraryService(
      repository,
      READER,
    ).yearInBooks(2026);
    expect(
      books.map(({ rating, yearPublished }) => [rating, yearPublished]),
    ).toEqual([
      [4, 1891],
      [2, null],
    ]);
  });

  it("flags a full live feed only when no export backs it", async () => {
    const service = new StoredLibraryService(repository, READER);
    await repository.importBooks(
      READER,
      Array.from({ length: 100 }, (_, index) =>
        book(`n${index}`, { source: "rss" }),
      ),
    );
    expect((await service.yearInBooks(2026)).partial).toBe(true);
    await repository.importBooks(READER, [book("csv")]);
    expect((await service.yearInBooks(2026)).partial).toBe(false);
  });
});

describe("stackedUrl", () => {
  it("is offered only by a widget the page would accept", async () => {
    const service = new StoredLibraryService(repository, READER);
    const id = await widget();
    expect(await service.getWidgetSnippet()).toMatchObject({
      stackedUrl: `${ORIGIN}/stacked/${id}`,
    });
    await repository.updateWidget(READER, id, { showStats: false });
    expect(await service.getWidgetSnippet()).not.toHaveProperty("stackedUrl");
  });
});

describe("/api/v1/stacked.png", () => {
  const png = async (query: string) => {
    const { GET } = await import("../../../api/v1/stacked.png.js");
    return GET(new Request(`${ORIGIN}/api/v1/stacked.png${query}`));
  };

  it("draws the demo without touching a library", async () => {
    const response = await png("");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(response.headers.get("content-type")).toBe("image/png");
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
      1200, 630,
    ]);
  });

  it("follows the widget's sharing", async () => {
    await repository.importBooks(READER, [book("1")]);
    const id = await widget();
    expect((await png(`?widget=${id}&year=2026`)).status).toBe(200);
    await repository.updateWidget(READER, id, { enabled: false });
    expect((await png(`?widget=${id}&year=2026`)).status).toBe(404);
  });
});
