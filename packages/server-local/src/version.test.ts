import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createServer, serverImplementation } from "./server.js";
import { serverVersion } from "./version.js";

describe("server version", () => {
  it("comes from the goodreads-mcp package.json", () => {
    const { version } = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version: string };

    expect(serverVersion).toBe(version);
    expect(serverImplementation()).toEqual({
      name: "goodreads-mcp",
      version,
    });
    const server = createServer({
      listShelves: async () => [],
      getReadingList: async () => [],
      getCurrentlyReading: async () => [],
      getRecentlyRead: async () => [],
      readingBrief: async () => ({}),
      readingStats: async () => ({}),
      searchLibrary: async () => [],
      getBook: async () => ({ found: false }),
    });
    expect(
      (server.server as unknown as { _serverInfo: { version: string } })
        ._serverInfo.version,
    ).toBe(version);
  });

  it("is the only version used by the hosted MCP endpoints", () => {
    for (const path of [
      "../../../api/server.ts",
      "../../../api/oauth-mcp.ts",
    ]) {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      expect(source).toContain("serverImplementation()");
      expect(source).not.toContain('version: "0.1.0"');
    }
  });
});
