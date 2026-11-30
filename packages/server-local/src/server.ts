import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { errorResult, jsonResult } from "./result.js";
import { serverVersion } from "./version.js";

export function serverImplementation(): { name: string; version: string } {
  return { name: "goodreads-mcp", version: serverVersion };
}

export interface LibraryTools {
  listShelves(): Promise<unknown>;
  getReadingList(shelf: string, limit: number): Promise<unknown>;
  getCurrentlyReading(limit: number): Promise<unknown>;
  getRecentlyRead(limit: number): Promise<unknown>;
  readingBrief(year?: number): Promise<unknown>;
  readingStats(year?: number): Promise<unknown>;
  searchLibrary(query: string, limit: number): Promise<unknown>;
  getBook(lookup: { isbn?: string; title?: string }): Promise<unknown>;
}

const limit = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(20)
  .describe("Maximum number of books to return (1–100)");

export const shelfInput = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/)
  .describe("Shelf slug, such as read, currently-reading, or to-read");

export const searchQueryInput = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe("Text to search for");

const isbnInput = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .optional()
  .describe("ISBN-10 or ISBN-13");

const titleInput = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .optional()
  .describe("Exact book title");

function tool(handler: () => Promise<unknown>) {
  return async () => {
    try {
      return jsonResult(await handler());
    } catch (error) {
      return errorResult(error);
    }
  };
}

export function registerTools<T extends Pick<McpServer, "registerTool">>(
  server: T,
  library: LibraryTools,
): T {
  server.registerTool(
    "list_shelves",
    {
      title: "List Goodreads shelves",
      description:
        "List shelves from the user's Goodreads library export and RSS feed, including custom shelves.",
      inputSchema: {},
    },
    tool(() => library.listShelves()),
  );

  server.registerTool(
    "get_reading_list",
    {
      title: "Get a Goodreads shelf",
      description:
        "Get books from a Goodreads shelf, including author, ISBN, ratings, and reading dates.",
      inputSchema: {
        shelf: shelfInput,
        limit,
      },
    },
    async ({ shelf, limit: max }) => {
      try {
        return jsonResult(await library.getReadingList(shelf, max));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_currently_reading",
    {
      title: "Get currently reading",
      description: "Get books on the user's currently-reading shelf.",
      inputSchema: { limit },
    },
    async ({ limit: max }) => {
      try {
        return jsonResult(await library.getCurrentlyReading(max));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_recently_read",
    {
      title: "Get recently read books",
      description: "Get the user's most recently finished books.",
      inputSchema: {
        limit: limit.default(10),
      },
    },
    async ({ limit: max }) => {
      try {
        return jsonResult(await library.getRecentlyRead(max));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "reading_brief",
    {
      title: "Create a reading brief",
      description:
        "Create a Markdown-ready, shareable summary of the user's reading year, favorites, and recent books. It contains only facts from the connected library.",
      inputSchema: {
        year: z
          .number()
          .int()
          .min(1000)
          .max(9999)
          .optional()
          .describe("Optional four-digit calendar year"),
      },
    },
    async ({ year }) => {
      try {
        return jsonResult(await library.readingBrief(year));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "reading_stats",
    {
      title: "Get reading statistics",
      description:
        "Calculate books read, pages, ratings, monthly pace, and top authors from the connected library.",
      inputSchema: {
        year: z
          .number()
          .int()
          .min(1000)
          .max(9999)
          .optional()
          .describe("Optional four-digit calendar year"),
      },
    },
    async ({ year }) => {
      try {
        return jsonResult(await library.readingStats(year));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "search_library",
    {
      title: "Search Goodreads library",
      description:
        "Search the user's Goodreads books by title, author, ISBN, or shelf, including custom shelves.",
      inputSchema: {
        query: searchQueryInput,
        limit,
      },
    },
    async ({ query, limit: max }) => {
      try {
        return jsonResult(await library.searchLibrary(query, max));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_book",
    {
      title: "Get book details",
      description:
        "Find a book in the user's library by ISBN or exact title and enrich a found book with Open Library metadata. Unknown books return found: false.",
      inputSchema: {
        isbn: isbnInput,
        title: titleInput,
      },
    },
    async ({ isbn, title }) => {
      if (!isbn && !title) {
        return errorResult(new Error("Provide either isbn or title."));
      }
      try {
        return jsonResult(await library.getBook({ isbn, title }));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

export function createServer(library: LibraryTools): McpServer {
  return registerTools(new McpServer(serverImplementation()), library);
}
