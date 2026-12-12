import { describe, expect, it } from "vitest";
import { widgetSnippets } from "../src/snippets.js";

describe("widget snippets", () => {
  it("builds user-based embeds", () => {
    const snippets = widgetSnippets({
      baseUrl: "https://example.com/",
      user: "12345",
      shelf: "read",
      layout: "grid",
      theme: "dark",
      limit: 6,
      showStats: true,
    });
    expect(snippets.html).toContain(
      'src="https://example.com/sdk/v1/goodreads-shelf.js"',
    );
    expect(snippets.html).toContain(
      '<goodreads-shelf user="12345" shelf="read" layout="grid" theme="dark" limit="6" show-stats></goodreads-shelf>',
    );
    expect(snippets.react).toContain("<GoodreadsShelf");
    expect(snippets.react).toContain("showStats");
    expect(snippets.svgMarkdown).toContain("/api/v1/card.svg?user=12345");
    expect(snippets.jsonUrl).toContain("/api/v1/widget/public?user=12345");
  });

  it("builds widget-based embeds without exposing an account", () => {
    const snippets = widgetSnippets({
      baseUrl: "https://example.com",
      widgetId: "w_abcdefghijklmnopqrstuvwx",
      shelf: "to-read",
      hideBadge: true,
    });
    expect(snippets.html).toContain('widget="w_abcdefghijklmnopqrstuvwx"');
    expect(snippets.html).not.toContain("user=");
    expect(snippets.svgMarkdown).toContain(
      "card.svg?widget=w_abcdefghijklmnopqrstuvwx",
    );
    expect(snippets.jsonUrl).toContain(
      "/api/v1/widget/w_abcdefghijklmnopqrstuvwx?",
    );
    expect(snippets.studioUrl).toContain("widget=w_abcdefghijklmnopqrstuvwx");
  });

  it("falls back to safe defaults for unknown options", () => {
    const snippets = widgetSnippets({
      baseUrl: "https://example.com",
      user: "1",
      shelf: "read; drop table",
      layout: "hologram",
      theme: "neon",
      limit: 5000,
    });
    expect(snippets.html).toContain('shelf="currently-reading"');
    expect(snippets.html).toContain('layout="shelf"');
    expect(snippets.html).toContain('theme="editorial"');
    expect(snippets.html).toContain('limit="100"');
  });

  it("uses a clear placeholder when no identity exists", () => {
    const snippets = widgetSnippets({ baseUrl: "https://example.com" });
    expect(snippets.html).toContain('user="YOUR_ID"');
    expect(snippets.svgMarkdown ?? snippets.svgMarkdown).toContain(
      "user=YOUR_ID",
    );
  });
});
