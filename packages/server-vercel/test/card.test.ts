import { describe, expect, it } from "vitest";
import { renderCardSvg } from "../src/card.js";

const books = [
  { title: "The Dispossessed", author: "Ursula K. Le Guin", rating: 5 },
  { title: "Thinking in Systems", author: "Donella Meadows", rating: 4 },
];

describe("README card", () => {
  it("renders the shelf, book, author, and rating", () => {
    const svg = renderCardSvg({ title: "Currently reading", books });
    expect(svg).toContain("CURRENTLY READING");
    expect(svg).toContain("The Dispossessed");
    expect(svg).toContain("Ursula K. Le Guin");
    expect(svg).toContain("goodreads-mcp");
    expect(svg.match(/<circle /g)).toHaveLength(5);
    expect(svg).toContain("+ 1 more on this shelf");
  });

  it("escapes hostile titles", () => {
    const svg = renderCardSvg({
      title: '"><script>alert(1)</script>',
      books: [{ title: "<script>alert(1)</script>", author: "& Co" }],
    });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;");
    expect(svg).toContain("&amp;");
  });

  it("never references external images, so GitHub renders it", () => {
    const svg = renderCardSvg({ title: "Read", books });
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("href=");
  });

  it("switches palettes per theme", () => {
    const light = renderCardSvg({ title: "Read", books, theme: "editorial" });
    const dark = renderCardSvg({ title: "Read", books, theme: "dark" });
    expect(light).toContain("#f7f4ee");
    expect(dark).toContain("#171717");
    expect(light).not.toBe(dark);
  });

  it("renders a readable placeholder when there is nothing to show", () => {
    const svg = renderCardSvg({
      title: "Read",
      books: [],
      message: "Add ?widget=<your widget id> to this card.",
    });
    expect(svg).toContain("Add ?widget=&lt;your widget id&gt; to this card.");
    expect(svg).not.toContain("<circle");
  });

  it("caps the visible spines at four", () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      title: `Book ${index}`,
      author: "A",
    }));
    const svg = renderCardSvg({ title: "Read", books: many });
    expect(svg).toContain("+ 3 more on this shelf");
  });
});
