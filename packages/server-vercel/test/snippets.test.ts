import { describe, expect, it } from "vitest";
import { widgetSnippets } from "../src/snippets.js";

describe("widget snippets", () => {
  it("builds full embeds for a widget id", () => {
    const snippets = widgetSnippets({
      baseUrl: "https://example.com/",
      widgetId: "w_abcdefghijklmnopqrstuvwx",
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
      '<goodreads-shelf widget="w_abcdefghijklmnopqrstuvwx" shelf="read" layout="grid" theme="dark" limit="6" show-stats></goodreads-shelf>',
    );
    expect(snippets.react).toContain("<GoodreadsShelf");
    expect(snippets.react).toContain("showStats");
    const studio = new URL(snippets.studioUrl);
    expect(studio.hash).toBe("#studio");
    expect(Object.fromEntries(studio.searchParams)).toEqual({
      widget: "w_abcdefghijklmnopqrstuvwx",
      shelf: "read",
      layout: "grid",
      theme: "dark",
      limit: "6",
      stats: "1",
      badge: "0",
    });
    expect(snippets.nextStep).toBeUndefined();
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

  it("uses a placeholder and a next step when no widget id exists", () => {
    const snippets = widgetSnippets({ baseUrl: "https://example.com" });
    expect(snippets.html).toContain('widget="YOUR_WIDGET_ID"');
    expect(snippets.svgMarkdown).toContain("card.svg?widget=YOUR_WIDGET_ID");
    expect(snippets.jsonUrl).toContain("/api/v1/widget/YOUR_WIDGET_ID?");
    expect(snippets.nextStep).toContain("https://example.com/connect");
    for (const text of Object.values(snippets)) {
      expect(text).not.toMatch(/user=|widget\/public/);
    }
  });

  it("ignores a malformed widget id", () => {
    const snippets = widgetSnippets({
      baseUrl: "https://example.com",
      widgetId: "w_<script>",
    });
    expect(snippets.html).toContain('widget="YOUR_WIDGET_ID"');
  });
});
