import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { openAuth } from "../packages/server-vercel/src/auth.js";
import {
  escapeHtml,
  htmlPage,
  jsonForScript,
  oauthQuery,
} from "../packages/server-vercel/src/html.js";

// Any client can register itself, so this page is the reader's one chance to
// notice an app they did not start. Each description says plainly what the
// token can do.
const SCOPE_DESCRIPTIONS: Record<string, string> = {
  openid: "Confirm which private connection is signing in.",
  profile: "See the basic profile of this private connection.",
  offline_access:
    "Stay connected without asking you again, until you remove the connection.",
  "library:read":
    "Read your connected shelves and imported history, including your reviews.",
  "account:write":
    "Delete the Goodreads data stored for this connection, and turn on a public bookshelf widget that shows your library.",
};

const MAX_CLIENT_NAME = 80;

export async function GET(request: Request): Promise<Response> {
  const ready = openAuth();
  if (!ready.ok) return ready.response;
  try {
    const query = oauthQuery(request);
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret || !(await verifyOAuthQueryParams(query, secret)))
      throw new Error("The OAuth request is invalid or expired.");
    const params = new URLSearchParams(query);
    const clientId = params.get("client_id");
    if (!clientId) throw new Error("The OAuth request has no client.");
    const destination = redirectHost(params.get("redirect_uri"));
    const client = await ready.auth.api
      .getOAuthClientPublic({
        query: { client_id: clientId },
        headers: request.headers,
      })
      .catch(() => null);
    if (!client)
      throw new Error(
        "This app is not registered, or your sign-in has expired. Start again from your AI app.",
      );
    const name = clientName(client.client_name);
    const scopes = (params.get("scope") ?? "").split(" ").filter(Boolean);
    return htmlPage(
      "Authorize Goodreads MCP",
      `<h1>Allow ${escapeHtml(name)} to use your Goodreads library?</h1><p><strong>${escapeHtml(name)}</strong> will receive access at <strong class="scope">${escapeHtml(destination)}</strong>.</p><p><strong>Only approve if you started this from your own AI app just now.</strong> If someone sent you this link, choose Deny. Whoever registered the app chose its name, so check the address above.</p><div class="card"><p>It will be able to:</p>${scopeList(scopes)}<button id="approve">Authorize</button> <button id="deny" class="secondary">Deny</button><p id="message" aria-live="polite"></p></div>`,
      `const q=${jsonForScript(query)};const buttons=document.querySelectorAll('button');const message=document.querySelector('#message');async function decide(accept){buttons.forEach(b=>b.disabled=true);try{const response=await fetch('/api/auth/oauth2/consent',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accept:accept,oauth_query:q})});const result=await response.json();if(!response.ok||!result.url)throw new Error(result.message||'Authorization failed.');location.assign(result.url)}catch(error){message.className='error';message.textContent=error.message;buttons.forEach(b=>b.disabled=false)}}document.querySelector('#approve').addEventListener('click',()=>decide(true));document.querySelector('#deny').addEventListener('click',()=>decide(false));`,
    );
  } catch (error) {
    return htmlPage(
      "Invalid OAuth request",
      `<h1>Could not authorize</h1><p class="error">${escapeHtml(error instanceof Error ? error.message : "Invalid request.")}</p>`,
      "",
      400,
    );
  }
}

function clientName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return "An unnamed app";
  return name.length > MAX_CLIENT_NAME
    ? `${name.slice(0, MAX_CLIENT_NAME)}…`
    : name;
}

// Better Auth signs a redirect_uri only after matching it against the client's
// registration, so this is where the authorization code will be sent.
function redirectHost(value: string | null): string {
  if (!value) throw new Error("The OAuth request has no redirect address.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("The OAuth request has an invalid redirect address.");
  }
  if (!url.host) return url.protocol.replace(/:$/, "");
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return loopback ? `${url.host} (this computer)` : url.host;
}

function scopeList(scopes: string[]): string {
  if (scopes.length === 0)
    return "<p>No specific permissions were requested.</p>";
  return scopes
    .map(
      (scope) =>
        `<p class="scope">${escapeHtml(scope)}</p><p>${escapeHtml(SCOPE_DESCRIPTIONS[scope] ?? "A permission Goodreads MCP does not describe.")}</p>`,
    )
    .join("");
}
