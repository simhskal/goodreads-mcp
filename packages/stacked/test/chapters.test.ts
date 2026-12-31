import { describe, expect, it } from "vitest";
import { chapters, landmark } from "../src/chapters.js";
import { demoBooks } from "../src/demo.js";
import { buildStack, type StackBook } from "../src/stack.js";

const find = (books: StackBook[], id: string) =>
  chapters(buildStack(books, 2026)).find((chapter) => chapter.id === id);

const book = (title: string, over: Partial<StackBook> = {}): StackBook => ({
  title,
  author: `Author of ${title}`,
  shelf: "read",
  dateRead: "2026-05-01",
  pages: 300,
  ...over,
});

describe("chapters", () => {
  it("points every chapter at books that are in the stack", () => {
    const stack = buildStack(demoBooks(2026), 2026);
    const told = chapters(stack);
    expect(told.map(({ id }) => id)).toEqual([
      "bookends",
      "thickest",
      "month",
      "crowd",
      "oldest",
      "author",
      "ribbons",
      "shape",
    ]);
    for (const index of told.flatMap((chapter) => chapter.books)) {
      expect(stack.books[index]).toBeDefined();
    }
  });

  it("says nothing it has no evidence for", () => {
    expect(chapters(buildStack([], 2026))).toEqual([]);
    expect(chapters(buildStack([book("Alone")], 2026))).toEqual([]);
  });

  it("names no busiest month on a tie", () => {
    const tie = [
      book("A"),
      book("B"),
      book("C", { dateRead: "2026-06-01" }),
      book("D", { dateRead: "2026-06-02" }),
    ];
    expect(find(tie, "month")).toBeUndefined();
  });

  it("does not count months still to come, or pages it does not know", () => {
    const month = find(
      [
        book("A", { dateRead: "2026-02-01" }),
        book("B", { dateRead: "2026-04-01" }),
        book("C", { dateRead: "2026-04-02", pages: undefined }),
      ],
      "month",
    );
    expect(month?.body).toBe(
      "2 books in one month. 2 months added nothing. Life happens.",
    );
  });

  it("needs a full star of disagreement", () => {
    expect(
      find([book("A", { rating: 4, averageRating: 4.2 })], "crowd"),
    ).toBeUndefined();
    expect(
      find([book("A", { rating: 5, averageRating: 3.4 })], "crowd")?.title,
    ).toBe("A deserved better.");
  });

  it.each([
    ["The Doorstop.", { pages: 700 }],
    ["The Dig Site.", { yearPublished: 1900 }],
    ["The Shrine.", { author: "Ada Finch" }],
    ["The Deck of Cards.", { pages: 120 }],
    ["The Snowdrift.", {}],
  ])("calls it %s", (title, over) => {
    const books = ["A", "B", "C", "D", "E"].map((name) => book(name, over));
    expect(find(books, "shape")?.title).toBe(title);
  });
});

it("compares only with things the stack is taller than", () => {
  expect(landmark(3)).toBeUndefined();
  expect(landmark(15)).toBe("a wine bottle");
  expect(landmark(400)).toBe("a basketball hoop");
});
