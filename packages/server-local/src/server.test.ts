import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import {
  registerPrompts,
  registerTools,
  searchQueryInput,
  shelfInput,
  type LibraryTools,
} from "./server.js";

describe("tool input limits", () => {
  it("accepts Goodreads shelf slugs and rejects everything else", () => {
    expect(shelfInput.parse(" currently-reading ")).toBe("currently-reading");
    expect(() => shelfInput.parse("my shelf")).toThrow();
    expect(() => shelfInput.parse("a".repeat(65))).toThrow();
    expect(() => shelfInput.parse("")).toThrow();
  });

  it("caps search text", () => {
    expect(searchQueryInput.parse("  dune ")).toBe("dune");
    expect(() => searchQueryInput.parse("a".repeat(201))).toThrow();
  });
});

describe("tool catalog", () => {
  it("registers every tool, including the widget snippet tool", () => {
    const { server, tools } = fakeServer();
    registerTools(server, fakeLibrary());
    expect([...tools.keys()].sort()).toEqual([
      "get_book",
      "get_currently_reading",
      "get_reading_list",
      "get_recently_read",
      "get_widget_snippet",
      "list_shelves",
      "reading_brief",
      "reading_stats",
      "search_library",
    ]);
  });

  it("delegates get_widget_snippet input to the library", async () => {
    const { server, tools } = fakeServer();
    let seen: unknown;
    registerTools(
      server,
      fakeLibrary({
        getWidgetSnippet: async (input) => {
          seen = input;
          return { html: "<goodreads-shelf></goodreads-shelf>" };
        },
      }),
    );

    const result = (await tools.get("get_widget_snippet")!.handler({
      shelf: "read",
      theme: "dark",
      limit: 4,
    })) as { content: Array<{ text: string }> };

    expect(seen).toEqual({ shelf: "read", theme: "dark", limit: 4 });
    expect(result.content[0]!.text).toContain("goodreads-shelf");
  });

  it("returns an error result instead of throwing", async () => {
    const { server, tools } = fakeServer();
    registerTools(
      server,
      fakeLibrary({
        getWidgetSnippet: async () => {
          throw new Error(
            "Connect a Goodreads account before using this tool.",
          );
        },
      }),
    );

    const result = (await tools.get("get_widget_snippet")!.handler({})) as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Connect a Goodreads account");
  });
});

describe("prompts", () => {
  it("registers the four starter prompts", () => {
    const { server, prompts } = fakeServer();
    registerPrompts(server);
    expect([...prompts.keys()].sort()).toEqual([
      "five_star_patterns",
      "reading_year_in_review",
      "website_bookshelf_widget",
      "what_to_read_next",
    ]);
  });

  it("passes a limit into the recommendation prompt", () => {
    const { server, prompts } = fakeServer();
    registerPrompts(server);
    const result = prompts.get("what_to_read_next")!.callback({
      limit: "2",
    }) as { messages: Array<{ content: { text: string } }> };
    expect(result.messages[0]!.content.text).toContain("Recommend 2 books");
    expect(result.messages[0]!.content.text).toContain("to-read");
  });

  it("chains the widget prompt into the snippet tool", () => {
    const { server, prompts } = fakeServer();
    registerPrompts(server);
    const result = prompts.get("website_bookshelf_widget")!.callback({
      shelf: "read",
      theme: "dark",
    }) as { messages: Array<{ content: { text: string } }> };
    expect(result.messages[0]!.content.text).toContain("get_widget_snippet");
    expect(result.messages[0]!.content.text).toContain('shelf "read"');
    expect(result.messages[0]!.content.text).toContain('theme "dark"');
    expect(result.messages[0]!.content.text).toContain("shelfMode add");
    expect(result.messages[0]!.content.text).toContain("explicit approval");
  });
});

function fakeServer(): {
  server: McpServer;
  tools: Map<
    string,
    { config: unknown; handler: (input: never) => Promise<unknown> }
  >;
  prompts: Map<string, { config: unknown; callback: (args: never) => unknown }>;
} {
  const tools = new Map<
    string,
    { config: unknown; handler: (input: never) => Promise<unknown> }
  >();
  const prompts = new Map<
    string,
    { config: unknown; callback: (args: never) => unknown }
  >();
  const server = {
    registerTool(
      name: string,
      config: unknown,
      handler: (input: never) => Promise<unknown>,
    ) {
      tools.set(name, { config, handler });
      return {};
    },
    registerPrompt(
      name: string,
      config: unknown,
      callback: (args: never) => unknown,
    ) {
      prompts.set(name, { config, callback });
      return {};
    },
  };
  return { server: server as unknown as McpServer, tools, prompts };
}

function fakeLibrary(overrides: Partial<LibraryTools> = {}): LibraryTools {
  const empty = async () => ({});
  return {
    listShelves: empty,
    getReadingList: empty,
    getCurrentlyReading: empty,
    getRecentlyRead: empty,
    readingBrief: empty,
    readingStats: empty,
    searchLibrary: empty,
    getBook: empty,
    getWidgetSnippet: empty,
    ...overrides,
  };
}
