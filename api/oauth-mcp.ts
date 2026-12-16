import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import {
  errorResult,
  jsonResult,
} from "../packages/server-local/src/result.js";
import {
  registerPrompts,
  registerTools,
  serverImplementation,
} from "../packages/server-local/src/server.js";
import {
  getDatabase,
  guardAbuse,
  LibraryRepository,
  mcpResource,
  openAuth,
  StoredLibraryService,
  type GoodreadsAuth,
} from "../packages/server-vercel/src/index.js";

const routes = new Map<string, (request: Request) => Promise<Response>>();

export function oauthMcpRoute(auth: GoodreadsAuth, resource: string) {
  const cached = routes.get(resource);
  if (cached) return cached;
  const route = requireMcpAuth(
    auth,
    async (request, claims) => {
      const authUserId =
        typeof claims.sub === "string" ? claims.sub : undefined;
      if (!authUserId)
        return Response.json(
          { error: "Authenticated identity is missing." },
          { status: 401 },
        );

      const library = new StoredLibraryService(
        new LibraryRepository(getDatabase()),
        authUserId,
      );
      const grantedScopes = new Set(
        typeof claims.scope === "string" ? claims.scope.split(/\s+/) : [],
      );
      const handler = createMcpHandler(
        (server) => {
          // mcp-handler v2 uses the protocol SDK v2 while the published local
          // server remains on SDK v1. Their registerTool surfaces are runtime
          // compatible; keep one tool catalog until the local package upgrades.
          registerTools(
            server as unknown as Parameters<typeof registerTools>[0],
            library,
          );
          registerPrompts(
            server as unknown as Parameters<typeof registerPrompts>[0],
          );
          server.registerTool(
            "configure_widget",
            {
              title: "Configure the bookshelf widget",
              description:
                "Create or update the account's public bookshelf widget: enable it, choose shelves, theme, layout, and whether reviews and stats are shown. Requires the account:write OAuth scope.",
              inputSchema: {
                enabled: z.boolean(),
                widgetId: z
                  .string()
                  .regex(/^w_[A-Za-z0-9_-]{20,64}$/)
                  .optional()
                  .describe(
                    "Target the widgetId returned by get_widget_snippet. Required for multiple widgets.",
                  ),
                shelfMode: z
                  .enum(["add", "replace"])
                  .optional()
                  .describe(
                    "Use add to preserve shared shelves. Only use replace after confirming the full new list and any removals.",
                  ),
                shelves: z
                  .array(
                    z
                      .string()
                      .regex(/^[A-Za-z0-9_-]{1,64}$/)
                      .describe("Shelf slug"),
                  )
                  .max(20)
                  .optional()
                  .describe(
                    "Shelves to share. An empty replacement shares read, currently-reading, to-read and favorites. Omit to keep existing settings.",
                  ),
                theme: z
                  .enum(["editorial", "dark", "minimal", "spines"])
                  .optional(),
                layout: z
                  .enum(["shelf", "grid", "strip", "currently-reading"])
                  .optional(),
                showReviews: z.boolean().optional(),
                showStats: z.boolean().optional(),
              },
            },
            async (input) => {
              if (!grantedScopes.has("account:write")) {
                return errorResult(
                  new Error("The account:write OAuth scope is required."),
                );
              }
              try {
                return jsonResult(await library.configureWidget(input));
              } catch (error) {
                return errorResult(error);
              }
            },
          );
          server.registerTool(
            "delete_account",
            {
              title: "Delete stored Goodreads data",
              description:
                "Permanently delete this account: Goodreads credentials, imported books, the login user, sessions, and OAuth grants.",
              inputSchema: { confirm: z.literal("DELETE") },
            },
            async () => {
              if (!grantedScopes.has("account:write")) {
                return errorResult(
                  new Error("The account:write OAuth scope is required."),
                );
              }
              try {
                return jsonResult(await library.deleteAccount());
              } catch (error) {
                return errorResult(error);
              }
            },
          );
        },
        {
          serverInfo: serverImplementation(),
          maxSubscriptions: 0,
          verboseLogs: process.env.NODE_ENV !== "production",
        },
      );
      return handler(request);
    },
    {
      resource,
      requiredScopes: ["library:read"],
      challengeScopes: ["library:read", "account:write"],
    },
  );
  routes.set(resource, route);
  return route;
}

export async function POST(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return limited;
  const ready = openAuth();
  if (!ready.ok) return ready.response;
  return oauthMcpRoute(ready.auth, mcpResource())(request);
}
