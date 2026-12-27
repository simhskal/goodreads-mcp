import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchShelf } from "../src/rss.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("hosted RSS fetch", () => {
  it("refuses a redirect away from goodreads.com", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://evil.example/rss" },
          }),
      ),
    );
    await expect(fetchShelf("123", "abc123-private", "read")).rejects.toThrow(
      "Redirect target is not allowed.",
    );
  });
});
