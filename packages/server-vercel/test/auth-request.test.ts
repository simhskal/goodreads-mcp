import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { redirectForNavigation, requestForAuth } from "../src/auth-request.js";

const ORIGIN = "https://books.example.com";

describe("requestForAuth", () => {
  it("restores the public path from the Vercel rewrite", async () => {
    const request = new Request(
      `${ORIGIN}/api/auth/[...all]?authPath=oauth2%2Fregister&unused=1`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goodreads-abuse-check": "handoff",
        },
        body: JSON.stringify({
          redirect_uris: ["http://127.0.0.1:9/callback"],
          client_name: "probe",
          token_endpoint_auth_method: "none",
        }),
      },
    );

    const restored = requestForAuth(request);
    const url = new URL(restored.url);
    expect(url.pathname).toBe("/api/auth/oauth2/register");
    expect(url.searchParams.has("authPath")).toBe(false);
    expect(url.searchParams.get("unused")).toBe("1");
    expect(restored.method).toBe("POST");
    expect(restored.headers.get("x-goodreads-abuse-check")).toBe("handoff");
    expect(await restored.json()).toMatchObject({ client_name: "probe" });
  });

  it("keeps authorize query parameters other than the rewrite suffix", () => {
    const request = new Request(
      `${ORIGIN}/api/auth/%5B...all%5D?authPath=oauth2/authorize&client_id=client-1&code_challenge=abc`,
    );
    const url = new URL(requestForAuth(request).url);
    expect(url.pathname).toBe("/api/auth/oauth2/authorize");
    expect(url.searchParams.get("client_id")).toBe("client-1");
    expect(url.searchParams.get("code_challenge")).toBe("abc");
    expect(url.searchParams.has("authPath")).toBe(false);
  });

  it("drops the rewrite suffix when the public path already arrived", () => {
    const request = new Request(`${ORIGIN}/api/auth/jwks?authPath=jwks`);
    expect(requestForAuth(request).url).toBe(`${ORIGIN}/api/auth/jwks`);
  });

  it("drops the rewrite suffix from a public authorize URL", () => {
    const request = new Request(
      `${ORIGIN}/api/auth/oauth2/authorize?response_type=code&authPath=oauth2%2Fauthorize&client_id=client-1`,
    );
    const url = new URL(requestForAuth(request).url);
    expect(url.pathname).toBe("/api/auth/oauth2/authorize");
    expect(url.searchParams.has("authPath")).toBe(false);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("client-1");
  });

  it("returns the same request when no rewrite suffix is present", () => {
    const request = new Request(`${ORIGIN}/api/auth/oauth2/authorize?a=1`);
    expect(requestForAuth(request)).toBe(request);
  });

  it("maps an empty suffix to the auth base path", () => {
    const request = new Request(`${ORIGIN}/api/auth/[...all]?authPath=`);
    expect(new URL(requestForAuth(request).url).pathname).toBe("/api/auth");
  });
});

describe("redirectForNavigation", () => {
  const AUTHORIZE = `${ORIGIN}/api/auth/oauth2/authorize?client_id=client-1`;
  const SIGN_IN = "/sign-in?client_id=client-1&sig=invented";

  function redirectJson(): Response {
    const response = Response.json({ redirect: true, url: SIGN_IN });
    response.headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    response.headers.append("set-cookie", "b=2; Path=/; HttpOnly");
    return response;
  }

  it("turns a redirect JSON answer to a navigation into a 302", async () => {
    const request = new Request(AUTHORIZE, {
      headers: {
        accept: "application/json",
        "sec-fetch-mode": "navigate",
      },
    });
    const response = await redirectForNavigation(request, redirectJson());
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGN_IN);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe(null);
    expect(response.headers.getSetCookie()).toEqual([
      "a=1; Path=/; HttpOnly",
      "b=2; Path=/; HttpOnly",
    ]);
    expect(await response.text()).toBe("");
  });

  it("redirects when fetch metadata is missing", async () => {
    const response = await redirectForNavigation(
      new Request(`${ORIGIN}/api/auth/oauth2/authorize/`),
      redirectJson(),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGN_IN);
  });

  it("redirects a navigation the Vercel toolbar refetched as CORS", async () => {
    const response = await redirectForNavigation(
      new Request(AUTHORIZE, {
        headers: {
          accept: "text/html",
          cookie: "__vercel_toolbar=1",
          "sec-fetch-mode": "cors",
        },
      }),
      redirectJson(),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGN_IN);
  });

  it("leaves other auth endpoints alone", async () => {
    for (const path of ["/api/auth/oauth2/continue", "/api/auth/get-session"]) {
      const original = redirectJson();
      const response = await redirectForNavigation(
        new Request(`${ORIGIN}${path}`),
        original,
      );
      expect(response).toBe(original);
    }
  });

  it("leaves non-GET authorize requests alone", async () => {
    const original = redirectJson();
    const response = await redirectForNavigation(
      new Request(AUTHORIZE, { method: "POST", body: "{}" }),
      original,
    );
    expect(response).toBe(original);
  });

  it("leaves JSON that is not a redirect alone", async () => {
    for (const original of [
      Response.json({ error: "invalid_request" }, { status: 400 }),
      Response.json({ redirect: false, url: SIGN_IN }),
      Response.json({ redirect: true }),
      new Response("not json", {
        headers: { "content-type": "application/json" },
      }),
      new Response(null, { status: 302, headers: { location: SIGN_IN } }),
    ]) {
      const response = await redirectForNavigation(
        new Request(AUTHORIZE),
        original,
      );
      expect(response).toBe(original);
    }
  });
});

describe("vercel auth rewrites", () => {
  const vercel = JSON.parse(
    readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8"),
  ) as {
    rewrites: Array<{ source: string; destination: string }>;
  };

  it("sends nested /api/auth paths to the catch-all function", () => {
    const rewrite = vercel.rewrites.find(
      (entry) => entry.destination === "/api/auth/[...all]",
    );
    expect(rewrite?.source).toBe("/api/auth/:authPath*");

    for (const path of [
      "/api/auth/oauth2/authorize",
      "/api/auth/oauth2/token",
      "/api/auth/oauth2/register",
      "/api/auth/oauth2/register/client-1",
      "/api/auth/oauth2/userinfo",
      "/api/auth/oauth2/revoke",
      "/api/auth/oauth2/introspect",
      "/api/auth/oauth2/end-session",
      "/api/auth/oauth2/continue",
      "/api/auth/oauth2/consent",
      "/api/auth/sign-in/anonymous",
    ]) {
      expect(matchesAuthRewrite(rewrite!.source, path)).toBe(true);
    }
    expect(matchesAuthRewrite(rewrite!.source, "/api/auth/jwks")).toBe(true);
    expect(matchesAuthRewrite(rewrite!.source, "/oauth/mcp")).toBe(false);
  });
});

function matchesAuthRewrite(source: string, pathname: string): boolean {
  if (source !== "/api/auth/:authPath*") {
    throw new Error(`Unsupported auth rewrite source: ${source}`);
  }
  const match = /^\/api\/auth(?:\/((?:[^/]+?)(?:\/(?:[^/]+?))*))?$/.exec(
    pathname,
  );
  return match != null && match[1] != null;
}
