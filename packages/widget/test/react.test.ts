import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoodreadsShelf } from "../src/react.js";

describe("React wrapper", () => {
  it("renders the custom element with mapped attributes", () => {
    const html = renderToStaticMarkup(
      createElement(GoodreadsShelf, {
        widget: "w_abcdefghijklmnopqrstuvwx",
        shelf: "read",
        layout: "grid",
        theme: "dark",
        limit: 6,
        showStats: true,
      }),
    );
    expect(html).toContain("<goodreads-shelf");
    expect(html).toContain('widget="w_abcdefghijklmnopqrstuvwx"');
    expect(html).toContain('shelf="read"');
    expect(html).toContain('layout="grid"');
    expect(html).toContain('theme="dark"');
    expect(html).toContain('limit="6"');
    expect(html).toContain("show-stats");
  });

  it("supports a widget id and omits optional attributes", () => {
    const html = renderToStaticMarkup(
      createElement(GoodreadsShelf, {
        widget: "w_abcdefghijklmnopqrstuvwx",
        hideBadge: true,
      }),
    );
    expect(html).toContain('widget="w_abcdefghijklmnopqrstuvwx"');
    expect(html).toContain("hide-badge");
    expect(html).not.toContain("show-stats");
  });

  it("refuses to render without an identity", () => {
    expect(() =>
      renderToStaticMarkup(createElement(GoodreadsShelf, {})),
    ).toThrow(/widget or demo/);
  });

  it("supports a local demo shelf", () => {
    const html = renderToStaticMarkup(
      createElement(GoodreadsShelf, { demo: "/demo/systems.json" }),
    );
    expect(html).toContain('demo="/demo/systems.json"');
  });
});
