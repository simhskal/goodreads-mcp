import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { anonymous, jwt } from "better-auth/plugins";
import {
  authBasePath,
  authSecret,
  legacyMcpResource,
  mcpResource,
  publicBaseUrl,
} from "./config.js";
import { getAuthDatabase, getDatabase } from "./db.js";
import {
  missingOAuthEnv,
  oauthConfigMessage,
  oauthUnavailableResponse,
} from "./oauth-guard.js";
import { LibraryRepository } from "./repository.js";

const scopes = [
  "openid",
  "profile",
  "offline_access",
  "library:read",
  "account:write",
] as const;

function createAuth() {
  const missing = missingOAuthEnv();
  if (missing.length > 0) throw new Error(oauthConfigMessage(missing));

  return betterAuth({
    appName: "Goodreads MCP",
    baseURL: publicBaseUrl(),
    basePath: authBasePath,
    // A bare Kysely instance is invisible to Better Auth 1.7. Its dialect is
    // private, so the adapter's driver checks all miss and it throws
    // "Failed to initialize database adapter" before running a query. Pass
    // the instance with an explicit Postgres type. Transactions stay on one
    // pooled client, which Supavisor transaction mode accepts.
    database: {
      db: getAuthDatabase(),
      type: "postgres",
      transaction: true,
    },
    secret: authSecret(),
    plugins: [
      anonymous({
        // Hosted accounts stay anonymous. The plugin would delete them when a
        // later sign-in links over the session, and its delete endpoint does
        // not remove stored library data. Unused anonymous users are purged
        // by the daily cron instead.
        disableDeleteAnonymousUser: true,
      }),
      jwt(),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource: mcpResource(),
        scopes: [...scopes],
        // Both URLs are this server. A token is still bound to the one resource
        // the client requested; /mcp does not accept an /oauth/mcp token.
        resources: [mcpResource(), legacyMcpResource()].map((identifier) => ({
          identifier,
          allowedScopes: [...scopes],
        })),
        clientRegistrationDefaultResources: [
          mcpResource(),
          legacyMcpResource(),
        ],
        clientRegistrationDefaultScopes: [...scopes],
        allowDynamicClientRegistration: true,
        // MCP clients register before the reader signs in. Registration stays
        // open to those clients, with per-IP throttles and a purge of clients
        // that never receive a grant.
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        postLogin: {
          page: "/connect",
          consentReferenceId: ({ user }) => user.id,
          shouldRedirect: async ({ user }) => {
            const profile = await new LibraryRepository(getDatabase()).profile(
              user.id,
            );
            return !profile;
          },
        },
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}

export type GoodreadsAuth = ReturnType<typeof createAuth>;

let authInstance: GoodreadsAuth | undefined;

// Build Better Auth on first use. Constructing it at import time calls
// getPool() and crashes the Vercel isolate when DATABASE_URL is unset.
export function getAuth(): GoodreadsAuth {
  if (!authInstance) authInstance = createAuth();
  return authInstance;
}

export function openAuth():
  { ok: true; auth: GoodreadsAuth } | { ok: false; response: Response } {
  const unavailable = oauthUnavailableResponse();
  if (unavailable) return { ok: false, response: unavailable };
  try {
    return { ok: true, auth: getAuth() };
  } catch (error) {
    console.error(
      "Goodreads MCP OAuth failed to start.",
      error instanceof Error ? error.name : "Error",
      sanitizeLogMessage(
        error instanceof Error ? error.message : "unknown error",
      ),
    );
    return {
      ok: false,
      response: Response.json(
        {
          error: "oauth_unavailable",
          message:
            "Goodreads MCP OAuth failed to start. Check the server logs.",
        },
        { status: 503, headers: { "cache-control": "no-store" } },
      ),
    };
  }
}

function sanitizeLogMessage(message: string): string {
  return message.replace(/\/\/[^/\s:]+:[^@\s/]+@/g, "//[redacted]@");
}
