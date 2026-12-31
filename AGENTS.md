# AGENTS.md

Brief for AI agents and new contributors working in this repository. Read this
file end-to-end before making changes, then consult [PLAN.md](PLAN.md) for
product rationale and [CONTRIBUTING.md](CONTRIBUTING.md) for review rules.

## What this project is

Goodreads MCP exposes a reader's own Goodreads library to Model Context Protocol
clients (Claude Code, Codex, and others) **without collecting a Goodreads
password**.

Goodreads retired its public API, so all data arrives through two sanctioned
channels:

| Channel              | Gives                                                | Limits                                    |
| -------------------- | ---------------------------------------------------- | ----------------------------------------- |
| Per-shelf RSS feeds  | Live shelf data: title, author, ISBN, ratings, dates | ~100 most recent items per shelf; RSS key |
| Goodreads CSV export | Complete library history including reviews           | Manual, human-in-the-loop export          |

Open Library is used only to enrich ISBN metadata in `get_book`.

## Hard boundaries — do not cross

These are non-negotiable and PRs violating them are rejected:

- **No Goodreads passwords or session cookies.** Ever, in any code path.
- **No scraping and no private/internal Goodreads APIs** (including the internal
  AppSync GraphQL endpoint) in the hosted paths.
- **No real secrets or real library exports in the repo.** Test fixtures must use
  invented data. The RSS key is a secret: never log it, echo it, or embed it in
  a URL that gets written to logs or error messages.
- **Keep the data layer pluggable.** If Goodreads retires RSS, Hardcover's
  GraphQL API is the intended migration target, so provider-specific logic stays
  behind the `core` data-source interfaces rather than leaking into servers.

## Repository layout

pnpm workspace, TypeScript, ESM throughout. Node.js 20+.

```text
packages/core           RSS parsing, CSV import, library queries, stats, Open Library
packages/server-local   stdio MCP server, published to npm as `@organized-chaos/goodreads-mcp`
packages/server-vercel  Vercel OAuth 2.1 provider, Postgres storage, onboarding UI
packages/widget         Embeddable bookshelf widget (web component and React)
packages/stacked        Year-in-books drawing, shared by the browser page and the PNG route
api/server.ts           Single-user Vercel Streamable HTTP endpoint (rewritten from /mcp)
public/index.html       Static landing page for the Vercel deployment
```

Package names:

- `@organized-chaos/goodreads-mcp-core` — shared library, built to `dist/` and consumed via
  `workspace:*`
- `@organized-chaos/goodreads-mcp` — the published stdio server (binary: `goodreads-mcp`)
- `@goodreads-mcp/server-vercel` — private hosted-server package
- `@organized-chaos/goodreads-widget` — the widget package

### Three deployment targets, one tool surface

The same nine tools (`list_shelves`, `get_reading_list`,
`get_currently_reading`, `get_recently_read`, `reading_brief`, `reading_stats`,
`search_library`, `get_book`, `get_widget_snippet`) are served by all targets:

1. **Local stdio** — reads `GOODREADS_USER_ID` / `GOODREADS_RSS_KEY` /
   `GOODREADS_CSV_PATH` from the environment. A library export is enough on its
   own. When both are set and RSS fails, tools answer from the CSV.
2. **Vercel (single user)** — `api/server.ts` wraps `mcp-handler` and reuses
   `registerTools` and `registerPrompts` from `server-local`. Intended for one
   Goodreads account, no OAuth. On the shared host, `/mcp` is an OAuth resource
   of its own (`{origin}/mcp`) so clients already configured with that URL can
   discover auth and call tools. Tokens stay audience-bound: `/mcp` rejects a
   token issued for `/oauth/mcp`, and `/oauth/mcp` rejects a token issued for
   `/mcp`. Self-hosted deployments still serve header-based `/mcp`.
3. **Vercel OAuth (multi-user)** — adds OAuth 2.1 with dynamic client
   registration, PKCE, refresh tokens, encrypted per-account Postgres storage, CSV upload,
   `configure_widget`, and `delete_account`.

**When adding or changing a tool, update all three.** Shared tool registration
lives in `packages/server-local/src/server.ts`; OAuth-only account operations
live in `api/oauth-mcp.ts`.

## Commands

```sh
corepack enable
pnpm install

pnpm check       # format:check + typecheck + test — run this once, before you push
pnpm build       # runs db:migrate, then builds packages
pnpm db:migrate  # apply hosted SQL migrations; skip non-production Vercel builds, or when no database URL is set
pnpm format     # prettier --write .
pnpm test
pnpm typecheck
```

Package-scoped work:

```sh
pnpm --filter goodreads-mcp dev                       # stdio server via tsx
pnpm --filter @goodreads-mcp/server-vercel typecheck
pnpm --filter @goodreads-mcp/server-vercel test
```

### Keep the loop cheap

The hosted-server tests run Postgres in WebAssembly, so the full suite is the
most expensive command here. On 4 cores in December 2026 it took 34 s, 92
CPU-seconds, and 3.5 GB of memory. One package took 1.5 s and 0.5 GB.

- While editing, run only what you touched:
  `pnpm --filter @organized-chaos/goodreads-mcp-core test`, or one file with
  `pnpm --filter @goodreads-mcp/server-vercel exec vitest run test/widget.test.ts`.
- Run `pnpm check` once per push, not after every edit. CI runs it again.
- When several agents or worktrees share a machine, run one `pnpm check` at a
  time. Two at once compete for every core and can hit the test timeouts.
- Batch commits into one push. Each push starts CI and a Vercel build.

CI (`.github/workflows/ci.yml`) runs `pnpm install --frozen-lockfile`,
`pnpm check`, and `pnpm build` on every PR. A newer push to the PR cancels the
older run. On `main`, `.github/workflows/release.yml` runs the same checks and
build before publishing. Vercel deploys the
repo separately through its Git integration.

## Conventions

- **ESM with explicit `.js` extensions on relative imports**, even in
  TypeScript source (`import { x } from "./types.js"`). This is required by the
  `nodenext`-style resolution the project uses; omitting it breaks the build.
- `packages/core/src/index.ts` is a barrel of `export *`. Add new modules there.
- Validate tool inputs with `zod` (v4). Keep versions pinned exactly where they
  already are pinned (`@modelcontextprotocol/sdk`, `zod`).
- MCP tool handlers return through the `jsonResult` / `errorResult` helpers so
  successes and failures have a consistent shape. Errors are surfaced as
  `isError` results with a human-readable message, not thrown.
- Prettier is the single formatting authority. Do not hand-format; run
  `pnpm format`.
- Tests are Vitest, colocated (`src/*.test.ts`) or in `test/`.
- **Add tests for any parsing or query change.** RSS and CSV parsing are the
  highest-risk surfaces in the codebase.

## Gotchas

- Two files depend on RSS's ~100-item cap being worked around by CSV. Don't
  "optimize" a query into RSS-only if it currently prefers imported CSV rows.
- `api/server.ts` imports `core` and `server-local` **from source**, not from
  `dist/`. Changes to those packages affect the Vercel function immediately, and
  a type error there fails the Vercel build even though it lives outside
  `packages/`.
- `pretypecheck` hooks build `@organized-chaos/goodreads-mcp-core` first; if typecheck fails with
  missing `dist/` types, run `pnpm build` once.
- The OAuth Vercel endpoint stores data in Supabase Postgres through `pg`.
  `pnpm build` applies `migrations/*.sql` when `POSTGRES_URL_NON_POOLING` or
  `DATABASE_URL` is set and `VERCEL_ENV` is unset or `production`. It logs a
  skip line and exits 0 when `VERCEL_ENV` is any other value, because Preview
  and Production share the same Supabase database. It also logs a skip line
  when neither database URL is set (CI and forks). Required environment:
  `DATABASE_URL`, `BETTER_AUTH_URL`,
  `BETTER_AUTH_SECRET`, `GOODREADS_CREDENTIAL_KEY`, and `CRON_SECRET`.
  `middleware.ts` rate limits
  `/mcp`, `/oauth/mcp`, `/api/auth/*`, `/connect`, and `/widget`. The public
  `/api/v1/*` handlers must each call `guardAbuse` instead, so CDN cache hits
  run no function.
  `/stacked/<widget id>` is a rewrite to `/api/v1/stacked` and follows the
  same rule.
  The daily cron in
  `vercel.json` purges unused anonymous users and unused OAuth clients.
- `api/auth/[...all].ts` only matches one path segment on Vercel.
  `/api/auth/oauth2/register` and the other nested Better Auth routes depend
  on the `/api/auth/:authPath*` rewrite in `vercel.json`. The function restores
  that public path before the abuse check and Better Auth see the request.
- RSS responses may be cached up to 15 minutes. Stale results during manual
  testing are usually the cache, not a bug.

## Before you finish

1. `pnpm check` and `pnpm build` both pass on the final commit.
2. New parsing/query behavior has tests, with invented fixture data.
3. No secrets, real user IDs, RSS keys, or exported libraries added.
4. Tool changes applied consistently across local, stateless Vercel, and OAuth Vercel targets.
5. README updated if setup, tools, or deployment steps changed.
