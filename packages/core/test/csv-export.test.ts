import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createLibrary,
  getBook,
  getReadingList,
  listShelves,
  parseGoodreadsCsv,
  searchLibrary,
} from "../src/index.js";

const fixture = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures/library-export.csv"),
  "utf8",
);

describe("Goodreads library export", () => {
  const books = parseGoodreadsCsv(fixture);
  const library = createLibrary(books);

  it("parses spreadsheet ISBNs, dates, ratings, and custom shelves", () => {
    expect(books.map((book) => book.title)).toEqual([
      "The Paper Lantern",
      "Current Tide",
      "Queue of Stars",
      "Shelf Club Notes",
    ]);
    expect(books[0]).toMatchObject({
      id: "goodreads:1001",
      author: "Mina Cole",
      additionalAuthors: ["Sam Ortiz"],
      isbn: "123456789X",
      isbn13: "9781234567890",
      rating: 5,
      averageRating: 4.21,
      pages: 286,
      yearPublished: 2019,
      dateRead: "2024-11-02T00:00:00.000Z",
      dateAdded: "2024-01-15T00:00:00.000Z",
      exclusiveShelf: "read",
      shelf: "read",
      shelves: ["read", "favorites", "night-reads"],
      readCount: 1,
      ownedCopies: 1,
      source: "csv",
    });
    expect(books[0]?.review).toBe(
      'Loved the ending, especially the last line.\nShe wrote "stay" and I did.',
    );
    expect(books[1]).toMatchObject({
      shelf: "currently-reading",
      shelves: ["currently-reading", "summer-picks"],
      exclusiveShelf: "currently-reading",
    });
    expect(books[1]?.isbn).toBeUndefined();
    expect(books[1]?.rating).toBeUndefined();
    expect(books[2]?.shelf).toBe("to-read");
    expect(books[3]).toMatchObject({
      isbn: "0140328726",
      isbn13: "9780140328721",
      rating: 4,
      shelves: ["read", "book-club", "favorites"],
      review: "Met on Tuesdays.\nBring notes.",
      dateRead: "2023-08-19T00:00:00.000Z",
    });
  });

  it("keeps the original year apart from the edition's", () => {
    const [classic] = parseGoodreadsCsv(
      "Title,Author,Year Published,Original Publication Year\nLow Tide,Bo Reyes,2004,1891",
    );
    expect(classic).toMatchObject({
      yearPublished: 2004,
      originalYearPublished: 1891,
    });
  });

  it("does not keep private notes from the export", () => {
    expect(JSON.stringify(books)).not.toContain("secret-note-should-not-leak");
    expect(fixture).toContain("secret-note-should-not-leak");
  });

  it("lists and searches custom shelves", () => {
    expect(listShelves(library)).toEqual([
      "book-club",
      "currently-reading",
      "favorites",
      "night-reads",
      "read",
      "summer-picks",
      "to-read",
    ]);
    expect(
      getReadingList(library, "night-reads").map((book) => book.title),
    ).toEqual(["The Paper Lantern"]);
    expect(
      getReadingList(library, "summer-picks").map((book) => book.title),
    ).toEqual(["Current Tide"]);
    expect(
      searchLibrary(library, "night-reads").map((book) => book.title),
    ).toEqual(["The Paper Lantern"]);
    expect(searchLibrary(library, "sam ortiz")).toHaveLength(1);
  });

  it("returns no book for an unknown title", () => {
    expect(getBook(library, { title: "Not In This Library" })).toBeUndefined();
    expect(getBook(library, { title: "The Paper Lantern" })?.isbn13).toBe(
      "9781234567890",
    );
  });

  it("rejects an impossible calendar date", () => {
    const books = parseGoodreadsCsv(
      "Title,Author,Date Read\nDay,Ada,2024/02/31\n",
    );
    expect(books[0]?.dateRead).toBeUndefined();
  });
});
