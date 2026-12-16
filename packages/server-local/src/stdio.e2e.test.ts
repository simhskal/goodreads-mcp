import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectCatalog } from "../../../test/mcp-catalog.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageRoot, "../..");
const fixturePath = resolve(
  repoRoot,
  "packages/core/test/fixtures/library-export.csv",
);
const privateNote = "secret-note-should-not-leak";
const reviewLine = "Loved the ending";

interface TextResult {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
}

function toolText(result: TextResult): unknown {
  expect(result.isError).not.toBe(true);
  const text = result.content.find((item) => item.type === "text")?.text;
  expect(text).toEqual(expect.any(String));
  return JSON.parse(text ?? "");
}

async function connectServer(
  command: string,
  args: string[],
  cwd: string,
  widgetId?: string,
) {
  const stderr: Buffer[] = [];
  const transport = new StdioClientTransport({
    command,
    args,
    cwd,
    stderr: "pipe",
    env: {
      ...getDefaultEnvironment(),
      GOODREADS_CSV_PATH: fixturePath,
      ...(widgetId ? { GOODREADS_WIDGET_ID: widgetId } : {}),
    },
  });
  transport.stderr?.on("data", (chunk: Buffer | string) => {
    stderr.push(Buffer.from(chunk));
  });
  const client = new Client({ name: "goodreads-mcp-e2e", version: "0.0.0" });
  await client.connect(transport);
  return {
    client,
    stderr: () => Buffer.concat(stderr).toString("utf8"),
  };
}

describe("built local server", () => {
  beforeAll(() => {
    execFileSync(
      "pnpm",
      ["--filter", "@organized-chaos/goodreads-mcp-core", "build"],
      { cwd: repoRoot, stdio: "inherit" },
    );
    execFileSync(
      "pnpm",
      ["--filter", "@organized-chaos/goodreads-mcp", "build"],
      {
        cwd: repoRoot,
        stdio: "inherit",
      },
    );
  }, 120_000);

  it("uses the widget id configured for stdio with an imported library", async () => {
    const id = "w_abcdefghijklmnopqrstuvwx";
    const { client } = await connectServer(
      process.execPath,
      [join(packageRoot, "dist/index.js")],
      packageRoot,
      id,
    );
    try {
      const missing = await client.callTool({
        name: "get_widget_snippet",
        arguments: {},
      });
      expect(missing.isError).toBe(true);
      expect(JSON.stringify(missing)).toContain(
        "Choose a shared shelf explicitly",
      );
      expect(
        toolText(
          await client.callTool({
            name: "get_widget_snippet",
            arguments: { shelf: "read", layout: "grid" },
          }),
        ),
      ).toMatchObject({
        html: expect.stringContaining(
          `widget="${id}" shelf="read" layout="grid"`,
        ),
        react: expect.stringContaining(id),
        studioUrl: expect.stringContaining(id),
        svgMarkdown: expect.stringContaining(id),
      });
    } finally {
      await client.close();
    }
  });

  it("answers every tool from the CSV fixture, including an unknown title", async () => {
    const { client, stderr } = await connectServer(
      process.execPath,
      [join(packageRoot, "dist/index.js")],
      packageRoot,
    );
    try {
      const version = JSON.parse(
        readFileSync(join(packageRoot, "package.json"), "utf8"),
      ) as { version: string };
      expect(client.getServerVersion()).toMatchObject({
        name: "goodreads-mcp",
        version: version.version,
      });

      await expectCatalog(client, false);
      expect(
        toolText(
          await client.callTool({ name: "get_widget_snippet", arguments: {} }),
        ),
      ).toMatchObject({
        html: expect.stringContaining("YOUR_WIDGET_ID"),
        nextStep: expect.stringContaining("/connect"),
      });
      expect(
        toolText(
          await client.callTool({ name: "list_shelves", arguments: {} }),
        ),
      ).toEqual(
        expect.arrayContaining([
          "night-reads",
          "summer-picks",
          "book-club",
          "favorites",
        ]),
      );
      expect(
        toolText(
          await client.callTool({
            name: "get_reading_list",
            arguments: { shelf: "night-reads", limit: 10 },
          }),
        ),
      ).toEqual([
        expect.objectContaining({
          title: "The Paper Lantern",
          author: "Mina Cole",
        }),
      ]);
      expect(
        toolText(
          await client.callTool({
            name: "get_currently_reading",
            arguments: { limit: 10 },
          }),
        ),
      ).toEqual([expect.objectContaining({ title: "Current Tide" })]);
      expect(
        toolText(
          await client.callTool({
            name: "get_recently_read",
            arguments: { limit: 10 },
          }),
        ),
      ).toEqual([
        expect.objectContaining({ title: "The Paper Lantern" }),
        expect.objectContaining({ title: "Shelf Club Notes" }),
      ]);
      expect(
        toolText(
          await client.callTool({
            name: "reading_stats",
            arguments: { year: 2024 },
          }),
        ),
      ).toMatchObject({ booksRead: 1, pagesRead: 286, averageRating: 5 });
      expect(
        toolText(
          await client.callTool({
            name: "reading_brief",
            arguments: { year: 2024 },
          }),
        ),
      ).toMatchObject({
        year: 2024,
        favoriteBooks: [{ title: "The Paper Lantern", rating: 5 }],
      });
      expect(
        toolText(
          await client.callTool({
            name: "search_library",
            arguments: { query: "night-reads", limit: 5 },
          }),
        ),
      ).toEqual([expect.objectContaining({ title: "The Paper Lantern" })]);
      expect(
        toolText(
          await client.callTool({
            name: "get_book",
            arguments: { title: "The Paper Lantern" },
          }),
        ),
      ).toMatchObject({
        title: "The Paper Lantern",
        isbn: "123456789X",
        shelves: expect.arrayContaining(["favorites", "night-reads"]),
      });
      expect(
        toolText(
          await client.callTool({
            name: "get_book",
            arguments: { title: "Not In This Library" },
          }),
        ),
      ).toEqual({ found: false });
    } finally {
      await client.close();
    }

    const logs = stderr();
    expect(logs).not.toContain(privateNote);
    expect(logs).not.toContain(reviewLine);
  }, 60_000);
});

describe("packed npm artifacts", () => {
  const directories: string[] = [];

  afterAll(() => {
    for (const directory of directories) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("packs the files npx needs, and the packed server starts", async () => {
    const destination = mkdtempSync(join(tmpdir(), "goodreads-mcp-pack-"));
    directories.push(destination);
    execFileSync(
      "pnpm",
      ["--filter", "@organized-chaos/goodreads-mcp-core", "build"],
      {
        cwd: repoRoot,
        stdio: "inherit",
      },
    );
    execFileSync(
      "pnpm",
      ["--filter", "@organized-chaos/goodreads-mcp", "build"],
      {
        cwd: repoRoot,
        stdio: "inherit",
      },
    );
    execFileSync("pnpm", ["pack", "--pack-destination", destination], {
      cwd: join(repoRoot, "packages/core"),
      stdio: "inherit",
    });
    execFileSync("pnpm", ["pack", "--pack-destination", destination], {
      cwd: packageRoot,
      stdio: "inherit",
    });

    const tarballs = readdirSync(destination).filter((name) =>
      name.endsWith(".tgz"),
    );
    const coreTarball = tarballs.find((name) => name.includes("core"));
    const cliTarball = tarballs.find(
      (name) => name.includes("goodreads-mcp") && !name.includes("core"),
    );
    expect(coreTarball).toBeDefined();
    expect(cliTarball).toBeDefined();

    const cliFiles = execFileSync(
      "tar",
      ["-tzf", join(destination, cliTarball!)],
      {
        encoding: "utf8",
      },
    );
    for (const entry of [
      "package/package.json",
      "package/README.md",
      "package/dist/index.js",
      "package/dist/server.js",
      "package/dist/csv-file.js",
      "package/dist/version.js",
    ]) {
      expect(cliFiles).toContain(entry);
    }
    expect(cliFiles).not.toContain("library-export.csv");
    const manifest = JSON.parse(
      execFileSync(
        "tar",
        ["-xOf", join(destination, cliTarball!), "package/package.json"],
        {
          encoding: "utf8",
        },
      ),
    ) as {
      name: string;
      version: string;
      mcpName: string;
      bin: { "goodreads-mcp": string };
      dependencies: Record<string, string>;
    };
    expect(manifest).toMatchObject({
      name: "@organized-chaos/goodreads-mcp",
      mcpName: "io.github.chaosorganized/goodreads-mcp",
      bin: { "goodreads-mcp": "dist/index.js" },
    });
    expect(manifest.dependencies["@organized-chaos/goodreads-mcp-core"]).toBe(
      manifest.version,
    );
    expect(JSON.stringify(manifest)).not.toContain("workspace:");

    const installDir = mkdtempSync(join(tmpdir(), "goodreads-mcp-npx-"));
    directories.push(installDir);
    execFileSync("npm", ["init", "-y"], { cwd: installDir, stdio: "inherit" });
    execFileSync(
      "npm",
      [
        "install",
        "--no-fund",
        "--no-audit",
        "--install-links",
        join(destination, coreTarball!),
        join(destination, cliTarball!),
      ],
      { cwd: installDir, stdio: "inherit", timeout: 180_000 },
    );

    const { client, stderr } = await connectServer(
      "npx",
      ["--no-install", "goodreads-mcp"],
      installDir,
    );
    try {
      expect(client.getServerVersion()?.version).toBe(manifest.version);
      expect(
        toolText(
          await client.callTool({ name: "list_shelves", arguments: {} }),
        ),
      ).toEqual(expect.arrayContaining(["night-reads", "summer-picks"]));
      expect(
        toolText(
          await client.callTool({
            name: "get_book",
            arguments: { title: "Not In This Library" },
          }),
        ),
      ).toEqual({ found: false });
    } finally {
      await client.close();
    }
    expect(stderr()).not.toContain(privateNote);
  }, 180_000);
});
