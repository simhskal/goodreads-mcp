import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, "..");
const repoRoot = resolve(packageRoot, "../..");
const sdkFile = resolve(repoRoot, "public/sdk/v1/goodreads-shelf.js");

const shared = {
  bundle: true,
  format: "esm",
  target: ["es2020"],
  legalComments: "none",
  logLevel: "warning",
};

await mkdir(dirname(sdkFile), { recursive: true });
await mkdir(resolve(packageRoot, "dist"), { recursive: true });

await build({
  ...shared,
  entryPoints: [resolve(packageRoot, "src/index.ts")],
  minify: true,
  outfile: resolve(packageRoot, "dist/index.js"),
});
await build({
  ...shared,
  entryPoints: [resolve(packageRoot, "src/client.ts")],
  minify: true,
  outfile: resolve(packageRoot, "dist/client.js"),
});
await build({
  ...shared,
  entryPoints: [resolve(packageRoot, "src/react.ts")],
  external: ["react"],
  minify: true,
  outfile: resolve(packageRoot, "dist/react.js"),
});
await build({
  ...shared,
  entryPoints: [resolve(packageRoot, "src/index.ts")],
  minify: true,
  outfile: sdkFile,
});

const bytes = await readFile(sdkFile);
const gzip = gzipSync(bytes);
console.log(
  `goodreads-shelf.js ${(bytes.length / 1024).toFixed(1)} KB, gzip ${(gzip.length / 1024).toFixed(1)} KB`,
);
