import { describe, expect, it } from "vitest";
import { shelves } from "../../../api/widget.js";
import { widgetManageContent } from "../src/widget-page.js";
import type { WidgetConfig } from "../src/types.js";

const base = "https://goodreads-mcp-chi.vercel.app";

const widget: WidgetConfig = {
  widgetId: "w_abcdefghijklmnopqrstuvwx",
  authUserId: "auth-1",
  enabled: true,
  allowedShelves: ["read"],
  showRatings: true,
  showReviews: false,
  showStats: true,
  defaultTheme: "dark",
  defaultLayout: "grid",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("widget manage page", () => {
  it("asks for a profile when none is connected", () => {
    const html = widgetManageContent({ widgets: [], baseUrl: base });
    expect(html).toContain("Connect your Goodreads profile first");
    expect(html).not.toContain("Create widget");
  });

  it("offers creation when nothing exists yet", () => {
    const html = widgetManageContent({
      widgets: [],
      baseUrl: base,
      goodreadsUserId: "42",
    });
    expect(html).toContain("Create a widget");
    expect(html).toContain('name="action" value="create"');
  });

  it("renders controls and snippets for an existing widget", () => {
    const html = widgetManageContent({
      widgets: [widget],
      baseUrl: base,
      goodreadsUserId: "42",
    });
    expect(html).toContain("w_abcdefghijklmnopqrstuvwx");
    expect(html).toContain("live");
    expect(html).toContain('name="action" value="rotate"');
    expect(html).toContain('name="action" value="delete"');
    expect(html).toContain('name="action" value="toggle"');
    expect(html).toContain("goodreads-shelf");
    expect(html).toContain('value="read"');
    expect(html).toContain("dark");
  });

  it("marks a disabled widget", () => {
    const html = widgetManageContent({
      widgets: [{ ...widget, enabled: false }],
      baseUrl: base,
      goodreadsUserId: "42",
    });
    expect(html).toContain("disabled");
    expect(html).toContain("Enable");
  });
});

describe("shelf list parsing", () => {
  it("dedupes, trims, and drops invalid shelves", () => {
    expect(shelves(" read, favorites ,read,, bad shelf,<x> ")).toEqual([
      "read",
      "favorites",
    ]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: 40 }, (_, index) => `shelf-${index}`);
    expect(shelves(many.join(","))).toHaveLength(20);
  });
});
