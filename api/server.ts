import { createMcpHandler } from "mcp-handler";
import { GoodreadsRssLibraryService } from "../packages/core/src/index.js";
import { redactRssKeyHeader } from "../packages/server-local/src/headers.js";
import { isSharedPublicDeployment } from "../packages/server-local/src/hosted.js";
import {
  registerPrompts,
  registerTools,
  serverImplementation,
} from "../packages/server-local/src/server.js";
import { guardAbuse } from "../packages/server-vercel/src/abuse.js";
import { openAuth } from "../packages/server-vercel/src/auth.js";
import { legacyMcpResource } from "../packages/server-vercel/src/config.js";
import { oauthMcpRoute } from "./oauth-mcp.js";

const route = async (request: Request) => {
  const limited = await guardAbuse(request);
  if (limited) return limited;

  // Shared-host /mcp is the OAuth resource {origin}/mcp. Clients pin the
  // token audience to the URL they were configured with.
  if (isSharedPublicDeployment()) {
    const ready = openAuth();
    if (!ready.ok) return ready.response;
    return oauthMcpRoute(ready.auth, legacyMcpResource())(request);
  }

  const { request: sanitized, rssKey } = redactRssKeyHeader(request);
  const handler = createMcpHandler(
    (server) => {
      let library: GoodreadsRssLibraryService | undefined;
      const service = () =>
        (library ??= new GoodreadsRssLibraryService(
          readConfig(sanitized, rssKey),
        ));

      registerTools(server as unknown as Parameters<typeof registerTools>[0], {
        listShelves: () => service().listShelves(),
        getReadingList: (shelf, limit) =>
          service().getReadingList(shelf, limit),
        getCurrentlyReading: (limit) => service().getCurrentlyReading(limit),
        getRecentlyRead: (limit) => service().getRecentlyRead(limit),
        readingBrief: (year) => service().readingBrief(year),
        readingStats: (year) => service().readingStats(year),
        searchLibrary: (query, limit) => service().searchLibrary(query, limit),
        getBook: (lookup) => service().getBook(lookup),
        getWidgetSnippet: (input) => service().getWidgetSnippet(input),
      });
      registerPrompts(
        server as unknown as Parameters<typeof registerPrompts>[0],
      );
    },
    {
      serverInfo: serverImplementation(),
      verboseLogs: process.env.NODE_ENV !== "production",
    },
  );

  return handler(sanitized);
};

export function statelessLibraryConfig(headers: Pick<Headers, "get">): {
  userId: string;
  rssKey?: string;
  widgetId?: string;
} {
  const userId = headers.get("x-goodreads-user-id")?.trim();
  const rssKey = headers.get("x-goodreads-rss-key")?.trim();
  const widgetId = headers.get("x-goodreads-widget-id")?.trim();

  if (!userId) {
    throw new Error(
      "X-Goodreads-User-ID is required. Configure it in your MCP client's HTTP headers.",
    );
  }

  if (!/^\d+$/.test(userId)) {
    throw new Error("X-Goodreads-User-ID must contain only digits.");
  }

  if (userId.length > 20) {
    throw new Error("X-Goodreads-User-ID must be at most 20 digits.");
  }

  if (rssKey && rssKey.length > 256) {
    throw new Error("X-Goodreads-RSS-Key is too long.");
  }

  return {
    userId,
    ...(rssKey ? { rssKey } : {}),
    ...(widgetId ? { widgetId } : {}),
  };
}

function readConfig(request: Request, rssKey: string | undefined) {
  return statelessLibraryConfig({
    get(name: string) {
      if (name.toLowerCase() === "x-goodreads-rss-key") return rssKey ?? null;
      return request.headers.get(name);
    },
  });
}

export { route as DELETE, route as GET, route as POST };
