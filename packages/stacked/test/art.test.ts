import { describe, expect, it } from "vitest";
import { FORMATS, renderPile, renderStackImage } from "../src/art.js";
import { demoBooks } from "../src/demo.js";
import { buildStack, type StackBook } from "../src/stack.js";

const many = (count: number): StackBook[] =>
  Array.from({ length: count }, (_, index) => ({
    title: `Volume ${index}`,
    author: "Ada Finch",
    shelf: "read",
    dateRead: "2026-05-01",
    pages: 300,
  }));

/** Top and height of each cover, bottom book first. */
function covers(svg: string) {
  return [
    ...svg.matchAll(
      /<g class="book"[\s\S]*?<rect x="[-\d.]+" y="([-\d.]+)" width="[\d.]+" height="([\d.]+)"[^>]*fill="([^"]+)"/g,
    ),
  ].map(([, top, height, fill]) => ({
    top: Number(top),
    height: Number(height),
    fill,
  }));
}

describe("the pile", () => {
  it("draws thickness in proportion to pages", () => {
    const [thin, thick] = covers(
      renderPile(
        buildStack(
          [
            { ...many(1)[0]!, dateRead: "2026-01-01", pages: 200 },
            { ...many(1)[0]!, title: "Thick", pages: 800 },
          ],
          2026,
        ),
      ),
    );
    expect(thick!.height / thin!.height).toBeCloseTo(4, 1);
  });

  it.each([1, 18, 120, 300])("keeps %i books inside the frame", (count) => {
    const drawn = covers(renderPile(buildStack(many(count), 2026)));
    expect(drawn).toHaveLength(count);
    expect(drawn.at(-1)!.top).toBeGreaterThan(80);
  });

  it("never gives neighbours the same colour", () => {
    const drawn = covers(renderPile(buildStack(many(60), 2026)));
    drawn.slice(1).forEach((cover, index) => {
      expect(cover.fill).not.toBe(drawn[index]!.fill);
    });
  });

  it("ribbons five-star books only", () => {
    const books = demoBooks(2026);
    const ribbons = (svg: string) => svg.match(/<path d="M\d+ [\d.]+H/g) ?? [];
    expect(ribbons(renderPile(buildStack(books, 2026)))).toHaveLength(
      books.filter(({ rating }) => rating === 5).length,
    );
  });
});

describe("shared images", () => {
  it.each(["og", "post", "story"] as const)("sizes %s", (format) => {
    const svg = renderStackImage(buildStack(demoBooks(2026), 2026), format);
    const { width, height } = FORMATS[format];
    expect(svg).toContain(`width="${width}" height="${height}"`);
    expect(svg).toContain("15 inches tall");
  });

  it("escapes titles and strips characters that break XML", () => {
    const svg = renderStackImage(
      buildStack(
        [{ ...many(1)[0]!, title: `<script>"&'\u0007`, pages: 900 }],
        2026,
      ),
      "post",
    );
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("\u0007");
    expect(svg).toContain("&lt;script&gt;&quot;&amp;&#39;");
  });

  it("claims no height when nothing could be measured", () => {
    const svg = renderStackImage(
      buildStack(
        many(2).map((book) => ({ ...book, pages: undefined })),
        2026,
      ),
      "og",
    );
    expect(svg).not.toContain("inches");
  });
});
