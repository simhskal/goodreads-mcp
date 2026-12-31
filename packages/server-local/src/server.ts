import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { WidgetSnippetOptions } from "@organized-chaos/goodreads-mcp-core";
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
  getWidgetSnippet(input: WidgetSnippetOptions): Promise<unknown>;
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

const widgetOptions = {
  shelf: shelfInput.optional(),
  layout: z
    .enum(["shelf", "grid", "strip", "currently-reading"])
    .optional()
    .describe("Widget layout"),
  theme: z
    .enum(["editorial", "dark", "minimal", "spines"])
    .optional()
    .describe("Widget theme"),
};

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

  server.registerTool(
    "get_widget_snippet",
    {
      title: "Get a bookshelf widget",
      description:
        "Return HTML, React, SVG Markdown, the widget studio URL and, for a widget that shares it, a stackedUrl page showing the year's books as a stack. Supply a shared shelf for a manually configured widget ID. OAuth selects an enabled widget and returns its widgetId. Without a widget, return Goodreads links or a setup template with nextStep.",
      inputSchema: {
        ...widgetOptions,
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Books to show (1–100)"),
      },
    },
    async (input) => {
      try {
        return jsonResult(await library.getWidgetSnippet(input));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

export function registerPrompts<T extends Pick<McpServer, "registerPrompt">>(
  server: T,
): T {
  server.registerPrompt(
    "what_to_read_next",
    {
      title: "What should I read next?",
      description:
        "Recommend books from the reader's own to-read shelf, grounded in their ratings and authors.",
      argsSchema: {
        limit: z
          .string()
          .regex(/^(?:[1-9]|10)$/)
          .optional(),
      },
    },
    ({ limit }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Use get_currently_reading, get_recently_read, get_reading_list on "to-read", and reading_stats. Recommend ${limit ?? 3} books from my own to-read shelf using only my ratings, authors, and shelves. For each pick, give one line of evidence from the data. Do not recommend books that are not in my library.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "reading_year_in_review",
    {
      title: "Reading year in review",
      description:
        "Turn the year's reading into a shareable brief, then add observations the numbers support.",
      argsSchema: {
        year: z
          .string()
          .regex(/^[1-9]\d{3}$/)
          .optional(),
      },
    },
    ({ year }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Call reading_brief${year ? ` for ${year}` : ""} and reading_stats${
              year ? ` for ${year}` : ""
            }. Present the brief as written, then add at most three observations that are directly supported by the returned numbers. Do not invent themes. Then call get_widget_snippet. If it returns a stackedUrl, offer that link${
              year ? ` with ?year=${year} added` : ""
            } as a picture of the year to share. Never turn on public sharing for this.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "five_star_patterns",
    {
      title: "What do my five-star books have in common?",
      description:
        "Group five-star books by author, shelf, and era without inventing themes.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "Use search_library and get_reading_list to gather my five-star books. Group them by author, recurring shelves, and publication era. Report only patterns the returned data supports, and name the books behind each pattern.",
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "website_bookshelf_widget",
    {
      title: "Put my shelf on my website",
      description:
        "Generate the embed for a personal site, blog, or GitHub profile README.",
      argsSchema: widgetOptions,
    },
    ({ shelf, theme, layout }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Call list_shelves to check my shelves. Use ${shelf ? `shelf "${shelf}"` : 'the "currently-reading" shelf'} if available, otherwise ask me to choose one.`,
              `Call get_widget_snippet for that shelf${layout ? ` with layout "${layout}"` : ""}${theme ? ` using theme "${theme}"` : ""}.`,
              "Explain any nextStep or unshared shelf. Ask for explicit approval before sharing anything publicly.",
              "Only after approval, if needed and available, call configure_widget with enabled true, shelfMode add, showReviews false for a new widget, and only the approved shelves. Preserve existing shelves and never guess a widgetId. If the target is unclear, stop and ask.",
              "Call get_widget_snippet again after any approved change. Show the returned HTML, React, SVG Markdown and studioUrl, and explain where to paste each snippet.",
            ].join(" "),
          },
        },
      ],
    }),
  );

  return server;
}

export function createServer(library: LibraryTools): McpServer {
  return registerPrompts(
    registerTools(new McpServer(serverImplementation()), library),
  );
}
