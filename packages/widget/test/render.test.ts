import { describe, expect, it } from "vitest";
import { renderBookshelf, type RenderState } from "../src/render.js";

const state: RenderState = {
  payload: {
    shelf: "currently-reading",
    books: [
      {
        title: "The Dispossessed",
        author: "Ursula K. Le Guin",
        isbn13: "9780061054884",
        rating: 5,
      },
      { title: "Thinking in Systems", author: "Donella Meadows" },
    ],
    stats: {
      booksRead: 12,
      pagesRead: 3400,
      ratedBooks: 9,
      averageRating: 4.2,
      authors: 8,
      topAuthors: [{ author: "Ursula K. Le Guin", count: 3 }],
    },
  },
  loading: false,
  layout: "shelf",
  theme: "editorial",
  showStats: true,
  hideBadge: false,
  baseUrl: "https://goodreads-mcp-chi.vercel.app",
  shelf: "currently-reading",
};

describe("shelf rendering", () => {
  it("renders books with accessible covers", () => {
    const html = renderBookshelf(state);
    expect(html).toContain("The Dispossessed");
    expect(html).toContain("Ursula K. Le Guin");
    expect(html).toContain(
      'alt="Cover of The Dispossessed by Ursula K. Le Guin"',
    );
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain("Currently reading");
  });

  it("uses Open Library when no cover is stored", () => {
    const html = renderBookshelf(state);
    expect(html).toContain(
      'src="https://covers.openlibrary.org/b/isbn/9780061054884-M.jpg"',
    );
  });

  it("renders a typographic spine behind every cover", () => {
    const html = renderBookshelf(state);
    expect(html).toContain('class="spine"');
    expect(html).toContain("The Dispossessed".slice(0, 1));
  });

  it("shows stats only when asked", () => {
    expect(renderBookshelf(state)).toContain("12 read");
    expect(renderBookshelf({ ...state, showStats: false })).not.toContain(
      "12 read",
    );
  });

  it("hides the badge on request", () => {
    expect(renderBookshelf(state)).toContain("ref=widget");
    expect(renderBookshelf({ ...state, hideBadge: true })).not.toContain(
      "ref=widget",
    );
  });

  it("escapes title and author", () => {
    const html = renderBookshelf({
      ...state,
      payload: {
        shelf: "read",
        books: [{ title: "<img src=x onerror=alert(1)>", author: "&" }],
      },
    });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&amp;");
  });

  it("renders grid, strip, and featured layouts", () => {
    expect(renderBookshelf({ ...state, layout: "grid" })).toContain(
      'class="books grid"',
    );
    expect(renderBookshelf({ ...state, layout: "strip" })).toContain(
      'class="books strip"',
    );
    expect(
      renderBookshelf({ ...state, layout: "currently-reading" }),
    ).toContain('class="featured"');
  });

  it("renders loading, empty, and error states", () => {
    expect(
      renderBookshelf({ ...state, loading: true, payload: undefined }),
    ).toContain('class="books shelf skeleton"');
    expect(
      renderBookshelf({
        ...state,
        payload: { shelf: "read", books: [] },
      }),
    ).toContain("No books on this shelf yet.");
    expect(
      renderBookshelf({ ...state, error: "Nope", loading: false }),
    ).toContain("Try again");
  });
});
