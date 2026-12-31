import { describe, expect, it } from "vitest";
import {
  buildStack,
  defaultStackYear,
  stackYears,
  undatedCount,
  type StackBook,
} from "../src/stack.js";

const book = (over: Partial<StackBook> = {}): StackBook => ({
  title: "Paper Lanterns",
  author: "Ada Finch",
  shelf: "read",
  dateRead: "2026-03-04",
  pages: 400,
  ...over,
});

describe("buildStack", () => {
  it("keeps one year in finishing order and measures it", () => {
    const stack = buildStack(
      [
        book({ title: "Last", dateRead: "2026-12-31T08:00:00.000Z" }),
        book({ title: "First", dateRead: "2026-01-01", pages: 200 }),
        book({ title: "Earlier year", dateRead: "2025-12-31" }),
      ],
      2026,
    );
    expect(stack.books.map(({ title }) => title)).toEqual(["First", "Last"]);
    expect(stack).toMatchObject({ pages: 600, inches: 1.5, unmeasured: 0 });
  });

  it("counts a book once when an export and the feed both have it", () => {
    const stack = buildStack(
      [
        book({ goodreadsId: "7", pages: null, rating: 4 }),
        book({ goodreadsId: "7", pages: 320, rating: 2 }),
      ],
      2026,
    );
    expect(stack.books).toHaveLength(1);
    expect(stack.books[0]).toMatchObject({ pages: 320, rating: 4 });
  });

  it("ignores finish dates on books that are not on the read shelf", () => {
    expect(
      buildStack(
        [
          book({ shelf: "to-read" }),
          book({ shelf: "read", exclusiveShelf: "abandoned" }),
        ],
        2026,
      ).books,
    ).toEqual([]);
  });

  it("leaves books without a page count out of the height", () => {
    const stack = buildStack([book(), book({ title: "Z", pages: 0 })], 2026);
    expect(stack).toMatchObject({ inches: 1, unmeasured: 1 });
    expect(stack.books[1]).not.toHaveProperty("inches");
  });

  it("drops the series and prefers the original publication year", () => {
    const [only] = buildStack(
      [
        book({
          title: "Tides (Harbour, #2)",
          yearPublished: 2004,
          originalYearPublished: -700,
        }),
      ],
      2026,
    ).books;
    expect(only).toMatchObject({ title: "Tides", published: -700 });
  });
});

describe("years", () => {
  it("lists years newest first and counts undated books", () => {
    const books = [
      book({ dateRead: "2024-02-02" }),
      book({ title: "B" }),
      book({ title: "C", dateRead: undefined }),
      book({ title: "D", dateRead: "not a date" }),
    ];
    expect(stackYears(books)).toEqual([2026, 2024]);
    expect(undatedCount(books)).toBe(2);
  });

  it.each([
    ["2026-12-31", [2026, 2025], 2026],
    ["2027-01-05", [2027, 2026], 2026],
    ["2027-03-01", [2027, 2026], 2027],
    ["2026-12-31", [2024, 2023], 2024],
    ["2026-12-31", [], 2026],
  ])("on %s with %j picks %i", (now, years, expected) => {
    expect(defaultStackYear(years, new Date(now))).toBe(expected);
  });
});
