import { describe, expect, it } from "vitest";
import { bookshelfUrl, fetchBookshelf, fetchDemoShelf } from "../src/client.js";

describe("client URLs", () => {
  it("builds a default-host widget URL", () => {
    expect(
      bookshelfUrl({
        widget: "w_abcdefghijklmnopqrstuvwx",
        shelf: "to-read",
        limit: 6,
      }),
    ).toBe(
      "https://goodreads-mcp-chi.vercel.app/api/v1/widget/w_abcdefghijklmnopqrstuvwx?shelf=to-read&limit=6",
    );
  });

  it("builds a widget URL", () => {
    expect(
      bookshelfUrl({
        widget: "w_abcdefghijklmnopqrstuvwx",
        baseUrl: "https://example.com/",
        shelf: "read",
      }),
    ).toBe(
      "https://example.com/api/v1/widget/w_abcdefghijklmnopqrstuvwx?shelf=read",
    );
  });

  it("rejects invalid ids", () => {
    expect(() => bookshelfUrl({})).toThrow(/widget id from \/connect/);
    expect(() => bookshelfUrl({ widget: "nope" })).toThrow(/widget id/);
  });
});

describe("fetchBookshelf", () => {
  const payload = {
    shelf: "currently-reading",
    books: [{ title: "A", author: "B" }],
  };

  it("returns a payload and sends an Accept header", async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const fetch = async (url: string, init?: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify(payload), { status: 200 });
    };
    await expect(
      fetchBookshelf({
        widget: "w_abcdefghijklmnopqrstuvwx",
        fetch: fetch as typeof globalThis.fetch,
      }),
    ).resolves.toEqual(payload);
    expect(seen?.url).toContain("/api/v1/widget/w_abcdefghijklmnopqrstuvwx");
    expect(new Headers(seen?.init?.headers).get("accept")).toBe(
      "application/json",
    );
  });

  it("turns a 404 into a readable message", async () => {
    const fetch = async () => new Response("{}", { status: 404 });
    await expect(
      fetchBookshelf({
        widget: "w_abcdefghijklmnopqrstuvwx",
        fetch: fetch as typeof globalThis.fetch,
      }),
    ).rejects.toThrow("This widget is not available.");
  });

  it("rejects a payload without books", async () => {
    const fetch = async () =>
      new Response(JSON.stringify({ shelf: "read" }), { status: 200 });
    await expect(
      fetchBookshelf({
        widget: "w_abcdefghijklmnopqrstuvwx",
        fetch: fetch as typeof globalThis.fetch,
      }),
    ).rejects.toThrow(/could not be loaded/);
  });
});

describe("fetchDemoShelf", () => {
  it("normalizes a demo file into a payload", async () => {
    const fetch = async () =>
      new Response(
        JSON.stringify({ name: "Demo", books: [{ title: "A", author: "B" }] }),
        { status: 200 },
      );
    await expect(
      fetchDemoShelf("/demo/x.json", fetch as typeof globalThis.fetch),
    ).resolves.toMatchObject({
      shelf: "demo",
      books: [{ title: "A", author: "B" }],
    });
  });

  it("rejects a malformed demo file", async () => {
    const fetch = async () => new Response("{}", { status: 200 });
    await expect(
      fetchDemoShelf("/demo/x.json", fetch as typeof globalThis.fetch),
    ).rejects.toThrow(/could not be loaded/);
  });
});
