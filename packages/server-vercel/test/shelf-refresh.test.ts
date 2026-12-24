import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { StoredLibraryService } from "../src/library-service.js";
import { LibraryRepository, type Database } from "../src/repository.js";
import { createTestDatabase } from "./postgres.js";

const SHELF = "currently-reading";

let opened: Awaited<ReturnType<typeof createTestDatabase>>;
let readers = 0;
let reader: string;
let statements: string[];
let db: Database;
let service: StoredLibraryService;
let fetchSpy: ReturnType<typeof vi.fn>;
let title: string;

// One database for the file; every test reads its own account.
beforeAll(async () => {
  opened = await createTestDatabase();
});

beforeEach(async () => {
  reader = `reader-${(readers += 1)}`;
  statements = [];
  db = {
    query: (text, values) => {
      statements.push(text);
      return opened.db.query(text, values);
    },
  };
  title = "Paper Lanterns";
  fetchSpy = vi.fn(
    async () =>
      new Response(
        `<rss><channel><item><book_id>1</book_id><title>${title}</title><author_name>Ada Vale</author_name></item></channel></rss>`,
      ),
  );
  vi.stubGlobal("fetch", fetchSpy);
  const repository = new LibraryRepository(db);
  await repository.saveProfile(reader, "1001", "https://example.test/1001");
  service = new StoredLibraryService(repository, reader);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function writes(): string[] {
  return statements.filter((text) => /^\s*(INSERT|UPDATE|DELETE)/.test(text));
}

it("serves a short shelf from storage while its import is fresh", async () => {
  const first = await service.getReadingList(SHELF, 12);
  expect(first).toMatchObject([{ title: "Paper Lanterns" }]);
  expect(fetchSpy).toHaveBeenCalledTimes(1);

  statements.length = 0;
  await expect(service.getReadingList(SHELF, 12)).resolves.toEqual(first);

  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(writes()).toEqual([]);
  expect(statements).toHaveLength(3);
});

it("imports again once the cache window ends", async () => {
  await service.getReadingList(SHELF, 12);
  await db.query(
    "UPDATE goodreads_rss_cache SET expires_at = NOW() - INTERVAL '1 second'",
  );
  title = "Tidal Maps";

  await expect(service.getReadingList(SHELF, 12)).resolves.toMatchObject([
    { title: "Tidal Maps" },
  ]);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it("retries an import that failed instead of treating it as fresh", async () => {
  const importBooks = vi
    .spyOn(LibraryRepository.prototype, "importBooks")
    .mockRejectedValueOnce(new Error("connection lost"));
  try {
    await expect(service.getReadingList(SHELF, 12)).rejects.toThrow();
    await expect(service.getReadingList(SHELF, 12)).resolves.toMatchObject([
      { title: "Paper Lanterns" },
    ]);
  } finally {
    importBooks.mockRestore();
  }
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it("rewrites a stored book only when a field changed", async () => {
  const repository = new LibraryRepository(db);
  const version = async () =>
    (
      await db.query(
        "SELECT xmin::text AS version FROM goodreads_books WHERE auth_user_id = $1",
        [reader],
      )
    ).rows;
  const book = {
    goodreadsId: "1",
    title: "Paper Lanterns",
    author: "Ada Vale",
    shelf: "read",
    source: "rss" as const,
  };
  await repository.importBooks(reader, [book]);
  const original = await version();

  await repository.importBooks(reader, [book]);
  await expect(version()).resolves.toEqual(original);

  await repository.importBooks(reader, [{ ...book, rating: 5 }]);
  await expect(version()).resolves.not.toEqual(original);
});
