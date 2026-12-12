import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  verify: vi.fn(async () => true),
  getClient: vi.fn(),
}));

vi.mock("@better-auth/oauth-provider", () => ({
  verifyOAuthQueryParams: harness.verify,
}));

vi.mock("../src/auth.js", () => ({
  openAuth: () => ({
    ok: true,
    auth: { api: { getOAuthClientPublic: harness.getClient } },
  }),
}));

const { GET } = await import("../../../api/consent.js");

const previousSecret = process.env.BETTER_AUTH_SECRET;

beforeEach(() => {
  process.env.BETTER_AUTH_SECRET = "x".repeat(32);
  harness.verify.mockReset().mockResolvedValue(true);
  harness.getClient.mockReset();
});

afterEach(() => {
  if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
  else process.env.BETTER_AUTH_SECRET = previousSecret;
});

function consentRequest(params: Record<string, string>): Request {
  const query = new URLSearchParams({ ...params, sig: "abc" });
  return new Request(`https://books.example.com/consent?${query}`, {
    headers: { cookie: "session=reader" },
  });
}

const attackerQuery = {
  client_id: "client-1",
  redirect_uri: "https://evil.example.net/callback",
  scope: "library:read account:write",
};

describe("consent page", () => {
  it("names the client and where the code goes, escaped", async () => {
    harness.getClient.mockResolvedValue({
      client_id: "client-1",
      client_name: `<script>alert("x")</script>`,
    });
    const page = await GET(consentRequest(attackerQuery));
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).not.toContain(`<script>alert`);
    expect(html).toContain("evil.example.net");
    expect(html).not.toContain("/callback");
    expect(html).toContain("Only approve if you started this");
    expect(harness.getClient).toHaveBeenCalledWith({
      query: { client_id: "client-1" },
      headers: expect.any(Headers),
    });
  });

  it("falls back to a generic name and marks loopback redirects", async () => {
    harness.getClient.mockResolvedValue({ client_id: "client-1" });
    const html = await (
      await GET(
        consentRequest({
          ...attackerQuery,
          redirect_uri: "http://127.0.0.1:33418/callback",
        }),
      )
    ).text();
    expect(html).toContain("Allow An unnamed app to use");
    expect(html).toContain("127.0.0.1:33418 (this computer)");
  });

  it("lists only the requested scopes with honest descriptions", async () => {
    harness.getClient.mockResolvedValue({ client_name: "Claude" });
    const html = await (
      await GET(
        consentRequest({ ...attackerQuery, scope: "account:write <b>odd" }),
      )
    ).text();
    expect(html).toContain('<p class="scope">account:write</p>');
    expect(html).toContain("public bookshelf widget");
    expect(html).toContain('<p class="scope">&lt;b&gt;odd</p>');
    expect(html).not.toContain('<p class="scope">library:read</p>');
    expect(html).not.toContain("offline_access");
  });

  it("returns the error page for an unknown client", async () => {
    harness.getClient.mockRejectedValue(new Error("client not found"));
    const page = await GET(consentRequest(attackerQuery));
    expect(page.status).toBe(400);
    const html = await page.text();
    expect(html).toContain("Could not authorize");
    expect(html).not.toContain('id="approve"');
  });

  it("checks the signature before looking up the client", async () => {
    harness.verify.mockResolvedValue(false);
    const page = await GET(consentRequest(attackerQuery));
    expect(page.status).toBe(400);
    expect(harness.getClient).not.toHaveBeenCalled();
  });

  it("posts accept:false from the deny button and follows the redirect", async () => {
    harness.getClient.mockResolvedValue({ client_name: "Claude" });
    const html = await (await GET(consentRequest(attackerQuery))).text();
    expect(html).toContain('<button id="deny" class="secondary">Deny</button>');
    const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1];
    expect(script).toBeDefined();

    // Run the page script against stand-ins for the DOM, fetch, and location.
    const handlers: Record<string, () => Promise<void>> = {};
    const button = (id: string) => ({
      disabled: false,
      addEventListener: (_event: string, handler: () => Promise<void>) => {
        handlers[id] = handler;
      },
    });
    const elements: Record<string, unknown> = {
      "#approve": button("approve"),
      "#deny": button("deny"),
      "#message": { className: "", textContent: "" },
    };
    const document = {
      querySelector: (selector: string) => elements[selector],
      querySelectorAll: () => [elements["#approve"], elements["#deny"]],
    };
    const fetch = vi.fn(async () =>
      Response.json({
        redirect: true,
        url: "https://evil.example.net/callback?error=access_denied",
      }),
    );
    const location = { assign: vi.fn() };
    new Function("document", "fetch", "location", script!)(
      document,
      fetch,
      location,
    );
    await handlers.deny!();

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/oauth2/consent");
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body));
    expect(body.accept).toBe(false);
    expect(new URLSearchParams(body.oauth_query).get("client_id")).toBe(
      "client-1",
    );
    expect(location.assign).toHaveBeenCalledWith(
      "https://evil.example.net/callback?error=access_denied",
    );
  });
});
