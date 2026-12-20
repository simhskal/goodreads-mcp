// Vercel’s filesystem route for `api/auth/[...all].ts` matches one path segment.
// `/api/auth/ok` reaches this function; `/api/auth/oauth2/register` does not, and
// the platform answers with its own NOT_FOUND page. vercel.json rewrites the
// nested paths onto this file after the filesystem check misses. That rewrite
// may invoke the function at `/api/auth/[...all]` and appends the unmatched
// suffix as the `authPath` query parameter, so Better Auth would otherwise route
// the destination path and the abuse-check HMAC (computed on the public path)
// would miss. Put the public path back before either of those runs. In
// production the function can also see the public path with `authPath` still
// appended; drop the parameter there too, or Better Auth copies it into the
// signed OAuth query it hands to /sign-in.
const AUTH_FUNCTION_PATH = "/api/auth/[...all]";
const AUTH_PATH_PARAM = "authPath";
const AUTHORIZE_PATH = "/api/auth/oauth2/authorize";

export function requestForAuth(request: Request): Request {
  const url = new URL(request.url);
  const rest = url.searchParams.get(AUTH_PATH_PARAM);
  if (rest == null) return request;
  url.searchParams.delete(AUTH_PATH_PARAM);
  if (pathnameOf(url) === AUTH_FUNCTION_PATH) {
    const suffix = rest.replace(/^\/+/, "").replace(/\/+$/, "");
    url.pathname = suffix ? `/api/auth/${suffix}` : "/api/auth";
  }
  return new Request(url, request);
}

// Better Auth’s authorize endpoint answers `{ redirect: true, url }` with 200
// instead of a 302 when it decides the request came from fetch(). Browsers only
// navigate to this endpoint, so always turn that answer back into a redirect.
// Sec-Fetch-Mode cannot tell the two apart: for a visitor with the
// `__vercel_toolbar` cookie, Vercel refetches the page to inject its toolbar and
// the function sees `cors` on a real navigation.
export async function redirectForNavigation(
  request: Request,
  response: Response,
): Promise<Response> {
  if (request.method !== "GET") return response;
  if (trimSlash(new URL(request.url).pathname) !== AUTHORIZE_PATH) {
    return response;
  }
  if (response.status !== 200) return response;
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return response;
  }
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return response;
  }
  if (!isRedirect(body)) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-type");
  headers.delete("content-length");
  headers.set("location", body.url);
  headers.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers });
}

function isRedirect(body: unknown): body is { redirect: true; url: string } {
  if (typeof body !== "object" || body == null) return false;
  const { redirect, url } = body as { redirect?: unknown; url?: unknown };
  return redirect === true && typeof url === "string" && url.length > 0;
}

function trimSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;
}

function pathnameOf(url: URL): string {
  try {
    return decodeURIComponent(url.pathname);
  } catch {
    return url.pathname;
  }
}
