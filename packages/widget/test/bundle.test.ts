import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const entry = resolve(here, "../src/index.ts");
const LIMIT = 12 * 1024;

describe("browser bundle budget", () => {
  it(`stays under ${LIMIT / 1024} KB gzipped with no runtime dependencies`, async () => {
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      target: ["es2020"],
      minify: true,
      write: false,
      legalComments: "none",
      metafile: true,
    });
    const output = result.outputFiles?.[0];
    expect(output).toBeTruthy();
    const gzip = gzipSync(output!.contents).length;
    expect(gzip).toBeLessThan(LIMIT);

    const inputs = Object.keys(result.metafile?.inputs ?? {});
    expect(inputs.some((path) => path.includes("node_modules"))).toBe(false);
  });
});
