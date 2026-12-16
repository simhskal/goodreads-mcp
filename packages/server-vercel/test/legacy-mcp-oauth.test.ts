import { createHash, randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type {
  OAuthClientInformationMixed,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { expectCatalog, toolJson } from "../../../test/mcp-catalog.js";
import type { PoolConfig } from "pg";

const harness = vi.hoisted(() => ({
  query: undefined as
    | ((sql: string) => Promise<{ rows: Array<{ identifier: string }> }>)
    | undefined,
  close: undefined as (() => Promise<void>) | undefined,
}));

vi.mock("pg", async () => {
  const actual = await vi.importActual<typeof import("pg")>("pg");
  const { createTestDatabase } = await import("./postgres.js");
  const { createPgConfig } = await import("@electric-sql/pglite/node-postgres");
  const { pg: database } = await createTestDatabase();
  harness.query = (sql) => database.query(sql);
  harness.close = () => database.close();

  class PglitePool extends actual.Pool {
    constructor(_config?: PoolConfig) {
      super(
        Object.assign(createPgConfig(database), {
          max: 1,
        }) as PoolConfig,
      );
    }
  }

  return { default: { Pool: PglitePool }, Pool: PglitePool };
});

const ORIGIN = "https://books.example.com";
const REDIRECT = "http://127.0.0.1:9/callback";
const LEGACY = `${ORIGIN}/mcp`;
const OAUTH = `${ORIGIN}/oauth/mcp`;

const env = {
  DATABASE_URL:
    "postgres://reader:secret@aws-1-us-west-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x",
  BETTER_AUTH_SECRET: "x".repeat(48),
  BETTER_AUTH_URL: ORIGIN,
  GOODREADS_CREDENTIAL_KEY: Buffer.alloc(32, 4).toString("base64"),
  VERCEL_PROJECT_PRODUCTION_URL: "goodreads-mcp-chi.vercel.app",
} as const;

afterEach(() => {
  sdkDispatch = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

afterAll(async () => {
  await harness.close?.();
});

describe("legacy /mcp OAuth", () => {
  it("publishes protected-resource metadata for /mcp and keeps /oauth/mcp", async () => {
    stubSharedEnv();
    const legacy = await import("../../../api/oauth-protected-resource-mcp.js");
    const current = await import("../../../api/oauth-protected-resource.js");
    const authorization =
      await import("../../../api/oauth-authorization-server.js");
    const vercel = JSON.parse(
      await readFile(
        fileURLToPath(new URL("../../../vercel.json", import.meta.url)),
        "utf8",
      ),
    ) as { rewrites: Array<{ source: string; destination: string }> };

    expect(vercel.rewrites).toContainEqual({
      source: "/.well-known/oauth-protected-resource/mcp",
      destination: "/api/oauth-protected-resource-mcp",
    });
    expect(vercel.rewrites).toContainEqual({
      source: "/.well-known/oauth-protected-resource/oauth/mcp",
      destination: "/api/oauth-protected-resource",
    });

    const legacyDocument = await legacy.GET(
      new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`),
    );
    expect(legacyDocument.status).toBe(200);
    expect(legacyDocument.headers.get("access-control-allow-origin")).toBe("*");
    expect(await legacyDocument.json()).toMatchObject({
      resource: LEGACY,
      authorization_servers: [`${ORIGIN}/api/auth`],
    });

    const root = await current.GET(
      new Request(`${ORIGIN}/.well-known/oauth-protected-resource`),
    );
    expect(await root.json()).toMatchObject({
      resource: OAUTH,
      authorization_servers: [`${ORIGIN}/api/auth`],
    });

    const server = await authorization.GET(
      new Request(`${ORIGIN}/.well-known/oauth-authorization-server`),
    );
    expect(server.status).toBe(200);
    const metadata = (await server.json()) as Record<string, unknown>;
    expect(metadata.issuer).toBe(`${ORIGIN}/api/auth`);
    expect(metadata.registration_endpoint).toBe(
      `${ORIGIN}/api/auth/oauth2/register`,
    );
    expect(metadata.code_challenge_methods_supported).toContain("S256");
    expect(metadata.dpop_signing_alg_values_supported).toEqual(
      expect.arrayContaining(["ES256", "RS256"]),
    );

    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "books.example.com");
    const hidden = await legacy.GET(
      new Request(
        "https://books.example.com/.well-known/oauth-protected-resource/mcp",
      ),
    );
    expect(hidden.status).toBe(404);

    const auth = (await import("../src/auth.js")).getAuth();
    const seeded = await harness.query?.(
      `select "identifier" from "oauthResource"`,
    );
    const identifiers = seeded?.rows.map((row) => row.identifier);
    expect(identifiers).toEqual(expect.arrayContaining([OAUTH, LEGACY]));
    await auth.handler(new Request(`${ORIGIN}/api/auth/ok`));
  });

  it("signs in through /mcp, refreshes, and rejects bad tokens", async () => {
    stubSharedEnv();
    const auth = (await import("../src/auth.js")).getAuth();
    const jar = new CookieJar();
    const clientId = await registerClient(auth, jar, "legacy-probe");
    const { verifier, challenge } = pkcePair();

    const missingPkce = await callAuth(
      auth,
      jar,
      authorizePath({
        clientId,
        resource: LEGACY,
      }),
    );
    expect(missingPkce.status).toBe(302);
    const missingLocation = missingPkce.headers.get("location") ?? "";
    expect(new URL(missingLocation).searchParams.get("error")).toBe(
      "invalid_request",
    );
    expect(missingLocation).not.toContain("/sign-in");

    const plain = await callAuth(
      auth,
      jar,
      authorizePath({
        clientId,
        resource: LEGACY,
        challenge,
        method: "plain",
      }),
    );
    const plainLocation = plain.headers.get("location") ?? "";
    const plainBody = await plain.text();
    expect(`${plain.status} ${plainLocation} ${plainBody}`).not.toContain(
      "/sign-in",
    );
    const plainError = plainLocation
      ? new URL(plainLocation, REDIRECT).searchParams.get("error")
      : null;
    expect(plain.status >= 400 || plainError).toBeTruthy();

    const authorize = await callAuth(
      auth,
      jar,
      authorizePath({
        clientId,
        resource: LEGACY,
        challenge,
        method: "S256",
      }),
    );
    const granted = await driveAuthorization(auth, jar, authorize);
    const code = granted.searchParams.get("code");
    expect(code).toEqual(expect.any(String));

    const rejected = await exchangeToken(auth, jar, {
      clientId,
      code: code!,
      verifier: randomBytes(32).toString("base64url"),
      resource: LEGACY,
    });
    expect(rejected.status).not.toBe(200);

    const issued = await exchangeToken(auth, jar, {
      clientId,
      code: code!,
      verifier,
      resource: LEGACY,
    });
    expect(issued.status, await issued.clone().text()).toBe(200);
    const first = (await issued.json()) as TokenResponse;
    expect(first.token_type?.toLowerCase()).toBe("bearer");
    expect(audiences(first.access_token!)).toContain(LEGACY);
    expect(audiences(first.access_token!)).not.toContain(OAUTH);
    expect(first.refresh_token).toEqual(expect.any(String));

    const refreshed = await callAuth(auth, jar, "/api/auth/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: first.refresh_token!,
        client_id: clientId,
        resource: LEGACY,
      }),
    });
    expect(refreshed.status, await refreshed.clone().text()).toBe(200);
    const next = (await refreshed.json()) as TokenResponse;
    expect(audiences(next.access_token!)).toContain(LEGACY);

    stubAuthFetch(auth);
    const mcp = await import("../../../api/server.js");
    const oauth = await import("../../../api/oauth-mcp.js");

    const anonymous = await mcp.POST(mcpRequest(LEGACY));
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(anonymous.headers.get("location")).toBeNull();

    const unsigned = await mcp.POST(
      mcpRequest(LEGACY, unsignedToken({ aud: LEGACY, scope: "library:read" })),
    );
    expect(unsigned.status).toBe(401);
    expect(await unsigned.text()).not.toContain("list_shelves");

    await expectTools(mcp.POST, LEGACY, next.access_token!, true);

    const oauthJar = new CookieJar();
    const oauthClient = await registerClient(auth, oauthJar, "oauth-probe");
    const oauthPkce = pkcePair();
    const oauthAuthorize = await callAuth(
      auth,
      oauthJar,
      authorizePath({
        clientId: oauthClient,
        resource: OAUTH,
        readOnly: true,
        challenge: oauthPkce.challenge,
        method: "S256",
      }),
    );
    const oauthGrant = await driveAuthorization(auth, oauthJar, oauthAuthorize);
    const oauthIssued = await exchangeToken(auth, oauthJar, {
      clientId: oauthClient,
      code: oauthGrant.searchParams.get("code")!,
      verifier: oauthPkce.verifier,
      resource: OAUTH,
    });
    expect(oauthIssued.status, await oauthIssued.clone().text()).toBe(200);
    const oauthToken = (await oauthIssued.json()) as TokenResponse;
    expect(audiences(oauthToken.access_token!)).toContain(OAUTH);
    expect(audiences(oauthToken.access_token!)).not.toContain(LEGACY);

    const wrongAudience = await mcp.POST(
      mcpRequest(LEGACY, oauthToken.access_token),
    );
    expect(wrongAudience.status).toBe(401);

    const legacyOnOauth = await oauth.POST(
      mcpRequest(OAUTH, next.access_token),
    );
    expect(legacyOnOauth.status).toBe(401);

    const oauthChallenge = await oauth.POST(mcpRequest(OAUTH));
    expect(oauthChallenge.status).toBe(401);
    expect(oauthChallenge.headers.get("www-authenticate")).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/oauth/mcp"`,
    );

    await expectTools(oauth.POST, OAUTH, oauthToken.access_token!, false);
  });

  it("completes SDK sign-in against /mcp and calls a tool", async () => {
    const server = createServer((req, res) => {
      void handleSdkRequest(req, res);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("The test server did not bind a port.");
    }
    const origin = `http://127.0.0.1:${address.port}`;
    try {
      for (const [name, value] of Object.entries(env)) {
        vi.stubEnv(name, name === "BETTER_AUTH_URL" ? origin : value);
      }
      vi.resetModules();

      const provider = new MemoryOAuthProvider();
      const transport = new StreamableHTTPClientTransport(
        new URL(`${origin}/mcp`),
        { authProvider: provider },
      );
      const client = new Client({ name: "legacy-mcp-e2e", version: "0" });
      let failure: unknown;
      try {
        await client.connect(transport);
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(UnauthorizedError);
      expect(provider.authorizationUrl).toBeInstanceOf(URL);

      const code = await completeHttpSignIn(provider.authorizationUrl!);
      await transport.finishAuth(code);
      await transport.close();

      const authedTransport = new StreamableHTTPClientTransport(
        new URL(`${origin}/mcp`),
        { authProvider: provider },
      );
      const authed = new Client({ name: "legacy-mcp-e2e", version: "0" });
      await authed.connect(authedTransport);
      const listed = await authed.listTools();
      expect(listed.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining(["list_shelves", "get_book"]),
      );
      const called = await authed.callTool({
        name: "list_shelves",
        arguments: {},
      });
      expect(JSON.stringify(called)).toContain("to-read");
      expect(called.isError).not.toBe(true);
      await authed.close();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 30_000);
});

let sdkDispatch: ((request: Request) => Promise<Response>) | undefined;

async function handleSdkRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const origin = `http://127.0.0.1:${serverPort(req)}`;
  const request = await nodeRequest(req, origin);
  const response = sdkDispatch
    ? await sdkDispatch(request)
    : await loadSdkDispatch().then((dispatch) => dispatch(request));
  await writeNodeResponse(res, response);
}

function serverPort(req: IncomingMessage): number {
  const host = req.headers.host ?? "127.0.0.1";
  return Number(new URL(`http://${host}`).port);
}

async function loadSdkDispatch(): Promise<
  (request: Request) => Promise<Response>
> {
  if (sdkDispatch) return sdkDispatch;
  const mcp = await import("../../../api/server.js");
  const oauth = await import("../../../api/oauth-mcp.js");
  const legacyMeta =
    await import("../../../api/oauth-protected-resource-mcp.js");
  const meta = await import("../../../api/oauth-protected-resource.js");
  const authorization =
    await import("../../../api/oauth-authorization-server.js");
  const signIn = await import("../../../api/sign-in.js");
  const connect = await import("../../../api/connect.js");
  const consent = await import("../../../api/consent.js");
  const authRoute = await import("../../../api/auth/[...all].js");
  sdkDispatch = async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") {
      return methodHandler(
        { GET: mcp.GET, POST: mcp.POST, DELETE: mcp.DELETE },
        request,
      );
    }
    if (pathname === "/oauth/mcp") return oauth.POST(request);
    if (pathname === "/.well-known/oauth-protected-resource/mcp") {
      return request.method === "OPTIONS"
        ? legacyMeta.OPTIONS()
        : legacyMeta.GET(request);
    }
    if (
      pathname === "/.well-known/oauth-protected-resource" ||
      pathname === "/.well-known/oauth-protected-resource/oauth/mcp"
    ) {
      return request.method === "OPTIONS" ? meta.OPTIONS() : meta.GET(request);
    }
    if (
      pathname === "/.well-known/oauth-authorization-server" ||
      pathname === "/.well-known/oauth-authorization-server/api/auth"
    ) {
      return request.method === "OPTIONS"
        ? authorization.OPTIONS()
        : authorization.GET(request);
    }
    if (pathname === "/sign-in") return signIn.GET(request);
    if (pathname === "/connect") {
      return request.method === "POST"
        ? connect.POST(request)
        : connect.GET(request);
    }
    if (pathname === "/consent") return consent.GET(request);
    if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
      return methodHandler(
        {
          GET: authRoute.GET,
          POST: authRoute.POST,
          PUT: authRoute.PUT,
          PATCH: authRoute.PATCH,
          DELETE: authRoute.DELETE,
          OPTIONS: authRoute.OPTIONS,
        },
        request,
      );
    }
    return new Response(`No route for ${pathname}`, { status: 404 });
  };
  return sdkDispatch;
}

function methodHandler(
  handlers: Partial<Record<string, (request: Request) => Promise<Response>>>,
  request: Request,
): Promise<Response> {
  const handler = handlers[request.method];
  if (!handler) return Promise.resolve(new Response(null, { status: 405 }));
  return handler(request);
}

async function nodeRequest(
  req: IncomingMessage,
  origin: string,
): Promise<Request> {
  const url = new URL(req.url ?? "/", origin);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else headers.set(key, value);
  }
  headers.delete("transfer-encoding");
  headers.delete("content-length");
  const method = req.method ?? "GET";
  const chunks: Buffer[] = [];
  if (method !== "GET" && method !== "HEAD") {
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
  }
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
  return new Request(url, { method, headers, body });
}

async function writeNodeResponse(
  res: ServerResponse,
  response: Response,
): Promise<void> {
  const headers = new Map<string, string[]>();
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    headers.set(key, [value]);
  });
  const cookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  const outgoing: Record<string, string | string[]> = {};
  for (const [key, values] of headers) {
    outgoing[key] = values.length === 1 ? (values[0] ?? "") : values;
  }
  if (cookies.length > 0) outgoing["set-cookie"] = cookies;
  res.writeHead(response.status, outgoing);
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function completeHttpSignIn(authorizationUrl: URL): Promise<string> {
  const jar = new CookieJar();
  let next = authorizationUrl;
  for (let hop = 0; hop < 8; hop += 1) {
    const code = next.searchParams.get("code");
    if (code) return code;
    if (next.pathname === "/sign-in") {
      const page = await fetch(next, { headers: { cookie: jar.header() } });
      jar.absorb(page);
      expect(page.status, await page.clone().text()).toBe(200);
      expect(await page.text()).toContain("/api/auth/sign-in/anonymous");
      const anonymous = await fetch(
        new URL("/api/auth/sign-in/anonymous", next.origin),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: jar.header(),
          },
          body: JSON.stringify({ oauth_query: pageQuery(next) }),
        },
      );
      jar.absorb(anonymous);
      expect(anonymous.status, await anonymous.clone().text()).toBe(200);
      const session = (await anonymous.json()) as { url?: string };
      next = new URL(session.url ?? "", next.origin);
      continue;
    }
    if (next.pathname === "/connect") {
      const form = new FormData();
      form.set("profile", "42424242");
      form.set("rss_key", "invented-test-key");
      const saved = await fetch(next, {
        method: "POST",
        headers: { cookie: jar.header() },
        body: form,
      });
      jar.absorb(saved);
      expect(saved.status, await saved.clone().text()).toBe(200);
      const continued = await fetch(
        new URL("/api/auth/oauth2/continue", next.origin),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: jar.header(),
          },
          body: JSON.stringify({
            postLogin: true,
            oauth_query: pageQuery(next),
          }),
        },
      );
      jar.absorb(continued);
      expect(continued.status, await continued.clone().text()).toBe(200);
      const result = (await continued.json()) as { url?: string };
      next = new URL(result.url ?? "", next.origin);
      continue;
    }
    if (next.pathname === "/consent") {
      const consent = await fetch(
        new URL("/api/auth/oauth2/consent", next.origin),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: jar.header(),
          },
          body: JSON.stringify({
            accept: true,
            oauth_query: pageQuery(next),
          }),
        },
      );
      jar.absorb(consent);
      expect(consent.status, await consent.clone().text()).toBe(200);
      const result = (await consent.json()) as { url?: string };
      next = new URL(result.url ?? "", next.origin);
      continue;
    }
    const response = await fetch(next, {
      redirect: "manual",
      headers: { cookie: jar.header() },
    });
    jar.absorb(response);
    const text = await response.text();
    if (response.status === 200) {
      const body = JSON.parse(text) as { url?: string };
      expect(body.url, text).toEqual(expect.any(String));
      next = new URL(body.url ?? "", next);
      continue;
    }
    expect(response.status, text).toBe(302);
    next = new URL(response.headers.get("location") ?? "", next);
  }
  throw new Error(`Sign-in did not return a code. Last URL: ${next.href}`);
}

class MemoryOAuthProvider implements OAuthClientProvider {
  authorizationUrl?: URL;
  private information?: OAuthClientInformationMixed;
  private tokenSet?: OAuthTokens;
  private verifier = "";

  get redirectUrl(): string {
    return REDIRECT;
  }

  get clientMetadata() {
    return {
      client_name: "legacy-mcp-e2e",
      redirect_uris: [REDIRECT],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none" as const,
    };
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.information;
  }

  saveClientInformation(information: OAuthClientInformationMixed): void {
    this.information = information;
  }

  tokens(): OAuthTokens | undefined {
    return this.tokenSet;
  }

  saveTokens(tokens: OAuthTokens): void {
    this.tokenSet = tokens;
  }

  redirectToAuthorization(authorizationUrl: URL): void {
    this.authorizationUrl = authorizationUrl;
  }

  saveCodeVerifier(codeVerifier: string): void {
    this.verifier = codeVerifier;
  }

  codeVerifier(): string {
    return this.verifier;
  }
}

function stubSharedEnv(): void {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
}

function stubAuthFetch(auth: {
  handler: (request: Request) => Promise<Response>;
}): void {
  const realFetch = globalThis.fetch.bind(globalThis);
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        input instanceof Request
          ? input.url
          : input instanceof URL
            ? input.toString()
            : String(input);
      if (url.startsWith(`${ORIGIN}/`)) {
        return auth.handler(new Request(url, init));
      }
      return realFetch(input, init);
    },
  );
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
};

function audiences(token: string): string[] {
  const segment = token.split(".")[1] ?? "";
  const payload = JSON.parse(Buffer.from(segment, "base64url").toString()) as {
    aud?: string | string[];
  };
  return typeof payload.aud === "string" ? [payload.aud] : (payload.aud ?? []);
}

function unsignedToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "none", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      iss: `${ORIGIN}/api/auth`,
      sub: "unsigned-user",
      azp: "unsigned-client",
      exp: Math.floor(Date.now() / 1000) + 600,
      ...payload,
    }),
  ).toString("base64url");
  return `${header}.${body}.`;
}

function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function authorizePath(input: {
  clientId: string;
  resource: string;
  challenge?: string;
  method?: string;
  readOnly?: boolean;
}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: REDIRECT,
    state: "state-1",
    scope: input.readOnly
      ? "openid profile offline_access library:read"
      : "openid profile offline_access library:read account:write",
    resource: input.resource,
  });
  if (input.challenge) params.set("code_challenge", input.challenge);
  if (input.method) params.set("code_challenge_method", input.method);
  return `/api/auth/oauth2/authorize?${params}`;
}

function mcpRequest(url: string, token?: string, body = "{}"): Request {
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request(url, { method: "POST", headers, body });
}

async function expectTools(
  post: (request: Request) => Promise<Response>,
  url: string,
  token: string,
  canWrite: boolean,
): Promise<void> {
  const client = new Client({ name: "widget-test", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        fetch: (input, init) => post(new Request(input, init)),
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    expect(client.getServerVersion()?.name).toBe("goodreads-mcp");
    await expectCatalog(client, true);
    const shelves = await client.callTool({
      name: "list_shelves",
      arguments: {},
    });
    expect(shelves.isError).not.toBe(true);
    expect(JSON.stringify(shelves)).toContain("to-read");

    const snippet = async () => {
      const result = await client.callTool({
        name: "get_widget_snippet",
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result)).not.toContain("invented-test-key");
      return toolJson(result);
    };
    const fallback = await snippet();
    expect(fallback).toMatchObject({
      html: expect.stringContaining("/review/list/42424242"),
    });
    if (canWrite) {
      const missingEnabled = await client.callTool({
        name: "configure_widget",
        arguments: { shelves: ["read"] },
      });
      expect(missingEnabled.isError).toBe(true);
    }
    const configured = await client.callTool({
      name: "configure_widget",
      arguments: {
        enabled: true,
        shelves: ["read"],
        layout: "grid",
        theme: "dark",
        showReviews: true,
      },
    });
    if (!canWrite) {
      expect(configured.isError).toBe(true);
      expect(JSON.stringify(configured)).toContain("account:write");
      expect(await snippet()).toEqual(fallback);
      return;
    }
    const saved = toolJson(configured);
    expect(saved).toMatchObject({
      enabled: true,
      showReviews: true,
      shelves: ["read"],
      widgetId: expect.stringMatching(/^w_/),
    });
    const live = await snippet();
    expect(live).toMatchObject({
      html: expect.stringContaining(
        `widget="${saved.widgetId}" shelf="read" layout="grid" theme="dark"`,
      ),
      react: expect.stringContaining(saved.widgetId),
      svgMarkdown: expect.stringContaining(saved.widgetId),
      studioUrl: expect.stringContaining(saved.widgetId),
    });
    expect(JSON.stringify(live)).not.toContain("42424242");
    const unshared = await client.callTool({
      name: "get_widget_snippet",
      arguments: { shelf: "private" },
    });
    expect(unshared.isError).toBe(true);
    expect(JSON.stringify(unshared)).toContain("This shelf is not shared");
    const disabled = await client.callTool({
      name: "configure_widget",
      arguments: { enabled: false },
    });
    expect(disabled.isError).not.toBe(true);
    expect(await snippet()).toMatchObject({
      html: expect.stringContaining("/review/list/42424242"),
    });
  } finally {
    await client.close();
  }
}

async function registerClient(
  auth: { handler: (request: Request) => Promise<Response> },
  jar: CookieJar,
  name: string,
): Promise<string> {
  const registered = await callAuth(auth, jar, "/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      redirect_uris: [REDIRECT],
      client_name: name,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(registered.status, await registered.clone().text()).toBe(201);
  const client = (await registered.json()) as { client_id?: string };
  expect(client.client_id).toEqual(expect.any(String));
  return client.client_id!;
}

async function exchangeToken(
  auth: { handler: (request: Request) => Promise<Response> },
  jar: CookieJar,
  input: { clientId: string; code: string; verifier: string; resource: string },
): Promise<Response> {
  return callAuth(auth, jar, "/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: REDIRECT,
      client_id: input.clientId,
      code_verifier: input.verifier,
      resource: input.resource,
    }),
  });
}

async function driveAuthorization(
  auth: { handler: (request: Request) => Promise<Response> },
  jar: CookieJar,
  authorize: Response,
): Promise<URL> {
  expect(authorize.status, await authorize.clone().text()).toBe(302);
  const signIn = new URL(authorize.headers.get("location") ?? "", ORIGIN);
  expect(signIn.pathname).toBe("/sign-in");
  const oauthQuery = pageQuery(signIn);
  const anonymous = await callAuth(auth, jar, "/api/auth/sign-in/anonymous", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ oauth_query: oauthQuery }),
  });
  expect(anonymous.status, await anonymous.clone().text()).toBe(200);
  const session = (await anonymous.json()) as { url?: string };
  let next = new URL(session.url ?? "", ORIGIN);
  if (next.pathname === "/connect") {
    const connect = await import("../../../api/connect.js");
    const form = new FormData();
    form.set("profile", "42424242");
    form.set("rss_key", "invented-test-key");
    const saved = await connect.POST(
      new Request(next.href, {
        method: "POST",
        headers: { cookie: jar.header() },
        body: form,
      }),
    );
    jar.absorb(saved);
    expect(saved.status, await saved.clone().text()).toBe(200);
    next = await continueOAuth(auth, jar, pageQuery(next), true);
  }
  if (next.pathname === "/consent") {
    const consent = await callAuth(auth, jar, "/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accept: true, oauth_query: pageQuery(next) }),
    });
    expect(consent.status, await consent.clone().text()).toBe(200);
    const consented = (await consent.json()) as { url?: string };
    next = new URL(consented.url ?? "", ORIGIN);
  }
  return next;
}

class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(response: Response): void {
    const listed =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [];
    for (const raw of listed) {
      const pair = raw.split(";", 1)[0] ?? "";
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  header(): string {
    return [...this.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
}

async function callAuth(
  auth: { handler: (request: Request) => Promise<Response> },
  jar: CookieJar,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const cookie = jar.header();
  if (cookie) headers.set("cookie", cookie);
  const response = await auth.handler(
    new Request(new URL(path, ORIGIN), {
      ...init,
      headers,
      redirect: "manual",
    }),
  );
  jar.absorb(response);
  return response;
}

function pageQuery(url: URL): string {
  return url.searchParams.get("oauth_query") ?? url.search.replace(/^\?/, "");
}

async function continueOAuth(
  auth: { handler: (request: Request) => Promise<Response> },
  jar: CookieJar,
  oauthQuery: string,
  postLogin = false,
): Promise<URL> {
  const response = await callAuth(auth, jar, "/api/auth/oauth2/continue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      postLogin
        ? { postLogin: true, oauth_query: oauthQuery }
        : { oauth_query: oauthQuery },
    ),
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const result = (await response.json()) as { url?: string };
  return new URL(result.url ?? "", ORIGIN);
}
