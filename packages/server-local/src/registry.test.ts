import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it, vi } from "vitest";
import { expectCatalog, toolJson } from "../../../test/mcp-catalog.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageRoot, "../..");

interface PackageJson {
  name: string;
  version: string;
  mcpName?: string;
}

interface ServerJson {
  $schema: string;
  name: string;
  description: string;
  version: string;
  repository?: { url: string; source: string; subfolder?: string };
  packages: Array<{
    registryType: string;
    registryBaseUrl?: string;
    identifier: string;
    version: string;
    transport: { type: string };
    environmentVariables?: Array<{ name: string }>;
  }>;
  remotes: Array<{ type: string; url: string }>;
}

const packageJson = JSON.parse(
  readFileSync(resolve(packageRoot, "package.json"), "utf8"),
) as PackageJson;

const serverJson = JSON.parse(
  readFileSync(resolve(repoRoot, "server.json"), "utf8"),
) as ServerJson;

describe("MCP registry metadata", () => {
  it("serves the stdio catalog and widget handler on stateless /mcp", async () => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", undefined);
    const client = new Client({ name: "registry-test", version: "1" });
    try {
      const { POST } = await import("../../../api/server.js");
      await client.connect(
        new StreamableHTTPClientTransport(
          new URL("https://books.example.com/mcp"),
          {
            fetch: (url, init) => POST(new Request(url, init)),
            requestInit: {
              headers: {
                "x-goodreads-user-id": "12345",
                "x-goodreads-widget-id": "w_abcdefghijklmnopqrstuvwx",
                "x-goodreads-rss-key": "invented-key",
              },
            },
          },
        ),
      );
      await expectCatalog(client, false);
      const missingShelf = await client.callTool({
        name: "get_widget_snippet",
        arguments: {},
      });
      expect(missingShelf.isError).toBe(true);
      expect(JSON.stringify(missingShelf)).toContain(
        "Choose a shared shelf explicitly",
      );
      const result = await client.callTool({
        name: "get_widget_snippet",
        arguments: { shelf: "read", layout: "strip", theme: "dark" },
      });
      expect(result.isError).not.toBe(true);
      expect(toolJson(result)).toMatchObject({
        html: expect.stringContaining(
          'widget="w_abcdefghijklmnopqrstuvwx" shelf="read" layout="strip" theme="dark"',
        ),
      });
      expect(JSON.stringify(result)).not.toMatch(/12345|invented-key/);
    } finally {
      await client.close();
      vi.unstubAllEnvs();
    }
  });

  it("matches the published npm package and hosted endpoint", () => {
    expect(packageJson.mcpName).toBe("io.github.chaosorganized/goodreads-mcp");
    expect(serverJson.name).toBe(packageJson.mcpName);
    expect(serverJson.$schema).toBe(
      "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
    );
    expect(serverJson.description.length).toBeGreaterThan(0);
    expect(serverJson.description.length).toBeLessThanOrEqual(100);
    expect(serverJson.version).toBe(packageJson.version);
    expect(serverJson.packages[0]).toMatchObject({
      registryType: "npm",
      registryBaseUrl: "https://registry.npmjs.org",
      identifier: packageJson.name,
      version: packageJson.version,
      transport: { type: "stdio" },
    });
    expect(serverJson.repository).toMatchObject({
      url: "https://github.com/simhskal/goodreads-mcp",
      source: "github",
      subfolder: "packages/server-local",
    });
    expect(
      serverJson.packages[0]?.environmentVariables?.map((entry) => entry.name),
    ).toEqual([
      "GOODREADS_USER_ID",
      "GOODREADS_RSS_KEY",
      "GOODREADS_CSV_PATH",
      "GOODREADS_WIDGET_ID",
    ]);
    expect(serverJson.remotes).toEqual([
      {
        type: "streamable-http",
        url: "https://goodreads-mcp-chi.vercel.app/oauth/mcp",
      },
    ]);
  });

  it("copies the package version into server.json from the changesets version script", () => {
    const rootPackage = JSON.parse(
      readFileSync(resolve(repoRoot, "package.json"), "utf8"),
    ) as { scripts: { version: string } };
    const releaseWorkflow = readFileSync(
      resolve(repoRoot, ".github/workflows/release.yml"),
      "utf8",
    );

    expect(rootPackage.scripts.version).toBe(
      "changeset version && node scripts/sync-server-json.mjs && prettier --write server.json public/.well-known/mcp/server-card.json",
    );
    expect(releaseWorkflow).toContain("version-script: pnpm run version");
  });

  it("keeps the static MCP server card aligned with server.json", () => {
    const serverCard = JSON.parse(
      readFileSync(
        resolve(repoRoot, "public/.well-known/mcp/server-card.json"),
        "utf8",
      ),
    ) as {
      serverInfo: { name: string; version: string; websiteUrl: string };
      remotes: Array<{ type: string; url: string }>;
      authentication: { required: boolean; schemes: string[] };
      tools: Array<{ name: string }>;
      prompts: Array<{ name: string }>;
    };

    expect(serverCard.serverInfo.name).toBe(serverJson.name);
    expect(serverCard.serverInfo.version).toBe(packageJson.version);
    expect(serverCard.remotes).toEqual(serverJson.remotes);
    expect(serverCard.authentication).toMatchObject({
      required: true,
      schemes: ["oauth2"],
    });
    expect(serverCard.tools.map((entry) => entry.name)).toEqual([
      "list_shelves",
      "get_reading_list",
      "get_currently_reading",
      "get_recently_read",
      "reading_brief",
      "reading_stats",
      "search_library",
      "get_book",
      "get_widget_snippet",
      "configure_widget",
      "delete_account",
    ]);
    expect(serverCard.prompts.map((entry) => entry.name)).toEqual([
      "what_to_read_next",
      "reading_year_in_review",
      "five_star_patterns",
      "website_bookshelf_widget",
    ]);
  });
});

describe("sync-server-json", () => {
  const scriptPath = resolve(repoRoot, "scripts/sync-server-json.mjs");

  function writeFixture(directory: string, version: string) {
    const packageJsonPath = join(directory, "package.json");
    const serverJsonPath = join(directory, "server.json");
    writeFileSync(
      packageJsonPath,
      `${JSON.stringify({ name: "@organized-chaos/goodreads-mcp", version }, null, 2)}\n`,
    );
    writeFileSync(
      serverJsonPath,
      `${JSON.stringify(
        {
          name: "io.github.chaosorganized/goodreads-mcp",
          description: "Kept while versions sync.",
          version: "0.0.1",
          packages: [
            {
              registryType: "npm",
              identifier: "@organized-chaos/goodreads-mcp",
              version: "0.0.1",
            },
            {
              registryType: "oci",
              identifier: "ghcr.io/example/goodreads-mcp",
              version: "0.0.2",
            },
          ],
        },
        null,
        2,
      )}\n`,
    );
    return { packageJsonPath, serverJsonPath };
  }

  it("updates the manifest version and every package version", () => {
    const directory = mkdtempSync(join(tmpdir(), "goodreads-mcp-registry-"));
    try {
      const { packageJsonPath, serverJsonPath } = writeFixture(
        directory,
        "0.2.1",
      );
      execFileSync(
        process.execPath,
        [scriptPath, "--package", packageJsonPath, "--server", serverJsonPath],
        { encoding: "utf8" },
      );
      const synced = JSON.parse(readFileSync(serverJsonPath, "utf8")) as {
        description: string;
        version: string;
        packages: Array<{ version: string }>;
      };

      expect(synced.version).toBe("0.2.1");
      expect(synced.packages.map((entry) => entry.version)).toEqual([
        "0.2.1",
        "0.2.1",
      ]);
      expect(synced.description).toBe("Kept while versions sync.");

      const formatted = readFileSync(serverJsonPath, "utf8");
      execFileSync(
        process.execPath,
        [scriptPath, "--package", packageJsonPath, "--server", serverJsonPath],
        { encoding: "utf8" },
      );
      expect(readFileSync(serverJsonPath, "utf8")).toBe(formatted);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("fails when the package version is missing", () => {
    const directory = mkdtempSync(join(tmpdir(), "goodreads-mcp-registry-"));
    try {
      const { packageJsonPath, serverJsonPath } = writeFixture(directory, "");
      const result = spawnSync(
        process.execPath,
        [scriptPath, "--package", packageJsonPath, "--server", serverJsonPath],
        { encoding: "utf8" },
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("missing a version");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
