import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryRepository, type Database } from "../src/repository.js";
import type { WidgetUpdate } from "../src/types.js";
import { WIDGET_CACHE_CONTROL } from "../src/widget.js";
import { createTestDatabase } from "./postgres.js";
import { StoredLibraryService } from "../src/library-service.js";

const harness = vi.hoisted(() => ({
  db: undefined as Database | undefined,
}));

vi.mock("../src/db.js", () => ({
  getDatabase: () => harness.db,
  getPool: () => {
    throw new Error("The pool is not used in these tests.");
  },
}));

const ORIGIN = "https://books.example.com";
let pool: PGlite;
let repository: LibraryRepository;
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  const opened = await createTestDatabase();
  pool = opened.pg;
  harness.db = opened.db;
  repository = new LibraryRepository(opened.db);
  await repository.saveProfile(
    "reader-1",
    "1001",
    "https://www.goodreads.com/user/show/1001",
  );
  await repository.importBooks("reader-1", [
    book("1", "Paper Lanterns", "read", 5),
    book("2", "Tidal Maps", "currently-reading", 4),
    book("3", "Quiet Orchards", "to-read"),
    book("4", "Salt Ledger", "favorites", 5),
  ]);
  fetchSpy = vi.fn(async () => {
    throw new Error("No outbound fetch is expected in this test.");
  });
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await pool.close();
});

describe("MCP widget changes", () => {
  const first = "w_aaaaaaaaaaaaaaaaaaaaaaaa";
  const second = "w_bbbbbbbbbbbbbbbbbbbbbbbb";
  const service = () => new StoredLibraryService(repository, "reader-1");
  async function fixture(id: string, shelves: string[]) {
    await pool.query(
      "INSERT INTO widget_configs (auth_user_id, widget_id, allowed_shelves, enabled) VALUES ('reader-1', $1, $2::text[], true)",
      [id, shelves],
    );
  }
  async function read(id: string, shelf: string) {
    const { GET } = await import("../../../api/v1/widget/[widgetId].js");
    return GET(
      new Request(`${ORIGIN}/api/v1/widget/${id}?shelf=${shelf}&limit=1`),
    );
  }

  it("refuses ambiguous changes and disables exactly the widget that supplied the snippet", async () => {
    await fixture(first, ["read"]);
    await fixture(second, ["to-read"]);
    const library = service();
    const snippet = await library.getWidgetSnippet({ shelf: "to-read" });
    expect(snippet).toMatchObject({ widgetId: second });
    await expect(library.configureWidget({ enabled: false })).rejects.toThrow(
      "multiple widgets",
    );
    await expect(
      library.configureWidget({
        enabled: true,
        widgetId: "w_cccccccccccccccccccccccc",
      }),
    ).rejects.toThrow("No matching widget");
    expect((await read(second, "to-read")).status).toBe(200);
    await library.configureWidget({ enabled: false, widgetId: second });
    expect((await read(second, "to-read")).status).toBe(404);
    expect((await read(first, "read")).status).toBe(200);
  });

  it("keeps old links working on add and requires an explicit replacement to remove shelves", async () => {
    await fixture(first, ["to-read"]);
    const library = service();
    const change = { enabled: true, shelves: ["favorites"] };
    await expect(library.configureWidget(change)).rejects.toThrow(
      "remove shared shelves",
    );
    const updated = await library.configureWidget({
      ...change,
      shelfMode: "add",
    });
    expect(updated.shelves).toEqual(["to-read", "favorites"]);
    expect((await read(first, "to-read")).status).toBe(200);
    expect((await read(first, "favorites")).status).toBe(200);
    await library.configureWidget({ ...change, shelfMode: "replace" });
    expect((await read(first, "to-read")).status).toBe(404);
  });

  it("preserves the default shelves when adding a custom shelf", async () => {
    await fixture(first, []);
    const updated = await service().configureWidget({
      enabled: true,
      shelves: ["fiction"],
      shelfMode: "add",
    });
    expect(updated.shelves).toEqual([
      "read",
      "currently-reading",
      "to-read",
      "favorites",
      "fiction",
    ]);
  });
});

describe("public widget shelves", () => {
  it("returns stored reviews only for widgets that share them", async () => {
    await repository.importBooks("reader-1", [
      { ...book("1", "Paper Lanterns", "read"), review: "Invented review" },
    ]);
    const { GET } = await import("../../../api/v1/widget/[widgetId].js");
    for (const showReviews of [true, false]) {
      const id = await enabledWidget({ showReviews });
      const response = await GET(
        new Request(`${ORIGIN}/api/v1/widget/${id}?shelf=read&limit=1`),
      );
      expect(response.status).toBe(200);
      const { books } = await response.json();
      expect(books[0].review).toBe(showReviews ? "Invented review" : undefined);
    }
  });

  it("serves the standard shelves when the owner lists none", async () => {
    const widgetId = await enabledWidget();
    const { GET } = await import("../../../api/v1/widget/[widgetId].js");

    const response = await GET(
      new Request(`${ORIGIN}/api/v1/widget/${widgetId}?shelf=read&limit=1`),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(WIDGET_CACHE_CONTROL);
    const body = (await response.json()) as { books: Array<{ title: string }> };
    expect(body.books.map((entry) => entry.title)).toEqual(["Paper Lanterns"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects any other shelf with 404, no fetch, and no cache row", async () => {
    const widgetId = await enabledWidget();
    const { GET } = await import("../../../api/v1/widget/[widgetId].js");

    for (const shelf of ["sci-fi", "made-up-shelf-123"]) {
      const response = await GET(
        new Request(`${ORIGIN}/api/v1/widget/${widgetId}?shelf=${shelf}`),
      );
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(cacheRows()).resolves.toBe(0);
  });

  it("serves exactly the owner's listed shelves", async () => {
    const widgetId = await enabledWidget({ allowedShelves: ["favorites"] });
    const { GET } = await import("../../../api/v1/widget/[widgetId].js");

    const listed = await GET(
      new Request(
        `${ORIGIN}/api/v1/widget/${widgetId}?shelf=favorites&limit=1`,
      ),
    );
    expect(listed.status).toBe(200);

    const standard = await GET(
      new Request(`${ORIGIN}/api/v1/widget/${widgetId}?shelf=read`),
    );
    expect(standard.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("applies the same rule to the preview and the README card", async () => {
    const widgetId = await enabledWidget();
    const preview = await import("../../../api/v1/preview.js");
    const card = await import("../../../api/v1/card.svg.js");

    const previewed = await preview.GET(
      new Request(`${ORIGIN}/api/v1/preview?widget=${widgetId}&shelf=random`),
    );
    expect(previewed.status).toBe(404);

    const carded = await card.GET(
      new Request(`${ORIGIN}/api/v1/card.svg?widget=${widgetId}&shelf=random`),
    );
    expect(carded.headers.get("cache-control")).toBe("no-store");
    expect(await carded.text()).toContain("That shelf is not shared.");

    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(cacheRows()).resolves.toBe(0);
  });

  it("caches a served card briefly and hides ratings when asked", async () => {
    const widgetId = await enabledWidget({ showRatings: false });
    const { GET } = await import("../../../api/v1/card.svg.js");

    const response = await GET(
      new Request(
        `${ORIGIN}/api/v1/card.svg?widget=${widgetId}&shelf=read&limit=1`,
      ),
    );

    expect(response.headers.get("cache-control")).toBe(WIDGET_CACHE_CONTROL);
    const svg = await response.text();
    expect(svg).toContain("Paper Lanterns");
    expect(svg).not.toContain("<circle");
  });
});

describe("public preview privacy", () => {
  it("omits ratings, stats, and the brief when the owner hides them", async () => {
    const widgetId = await enabledWidget({
      showRatings: false,
      showStats: false,
    });
    const { GET } = await import("../../../api/v1/preview.js");

    const response = await GET(
      new Request(
        `${ORIGIN}/api/v1/preview?widget=${widgetId}&shelf=read&limit=1`,
      ),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown> & {
      books: Array<Record<string, unknown>>;
    };
    expect(body.books[0]).not.toHaveProperty("rating");
    expect(body.books[0]).not.toHaveProperty("averageRating");
    expect(body).not.toHaveProperty("stats");
    expect(body).not.toHaveProperty("brief");
  });

  it("returns stats and the brief when the owner shares them", async () => {
    const widgetId = await enabledWidget();
    const { GET } = await import("../../../api/v1/preview.js");

    const response = await GET(
      new Request(
        `${ORIGIN}/api/v1/preview?widget=${widgetId}&shelf=read&limit=1`,
      ),
    );

    const body = (await response.json()) as {
      books: Array<{ rating?: number }>;
      stats?: { booksRead: number };
      brief?: { markdown: string };
    };
    expect(body.books[0]?.rating).toBe(5);
    expect(body.stats?.booksRead).toBe(1);
    expect(body.brief?.markdown).toContain("Paper Lanterns");
  });
});

async function enabledWidget(options: WidgetUpdate = {}): Promise<string> {
  const widget = await repository.createWidget("reader-1", {
    enabled: true,
    ...options,
  });
  return widget.widgetId;
}

async function cacheRows(): Promise<number> {
  const result = await pool.query<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM goodreads_rss_cache",
  );
  return result.rows[0]?.count ?? 0;
}

function book(id: string, title: string, shelf: string, rating?: number) {
  return {
    goodreadsId: id,
    title,
    author: "Invented Author",
    shelf,
    source: "csv" as const,
    ...(shelf === "read" ? { dateRead: "2026-03-01", pages: 240 } : {}),
    ...(rating === undefined ? {} : { rating }),
  };
}
