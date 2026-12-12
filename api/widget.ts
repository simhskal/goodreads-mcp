import {
  getDatabase,
  guardAbuse,
  htmlPage,
  LibraryRepository,
  openAuth,
  publicBaseUrl,
  widgetManageContent,
} from "../packages/server-vercel/src/index.js";

const SHELF = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_SHELVES = 20;

export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return limited;
  const ready = openAuth();
  if (!ready.ok) return ready.response;
  try {
    const session = await ready.auth.api.getSession({
      headers: request.headers,
    });
    if (!session) {
      return htmlPage(
        "Your widget",
        `<h1>Your widget</h1><p>Sign in from your MCP client first, then return
        here to manage a widget.</p><a class="button" href="/">Back to setup</a>`,
        "",
        401,
      );
    }
    const repository = new LibraryRepository(getDatabase());
    const [widgets, profile] = await Promise.all([
      repository.widgetsForUser(session.user.id),
      repository.profile(session.user.id),
    ]);
    const saved = new URL(request.url).searchParams.has("saved");
    return htmlPage(
      "Your widget",
      widgetManageContent({
        widgets,
        baseUrl: publicBaseUrl(),
        ...(profile ? { goodreadsUserId: profile.goodreadsUserId } : {}),
        ...(saved ? { saved } : {}),
      }),
    );
  } catch {
    return htmlPage(
      "Your widget",
      `<h1>Your widget</h1><p>Could not load your widgets. Try again.</p>`,
      "",
      500,
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return limited;
  const ready = openAuth();
  if (!ready.ok) return ready.response;

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const session = await ready.auth.api.getSession({
      headers: request.headers,
    });
    if (!session) return new Response("Unauthorized", { status: 401 });

    const form = await request.formData();
    const action = String(form.get("action") ?? "");
    const widgetId = String(form.get("widgetId") ?? "");
    const repository = new LibraryRepository(getDatabase());
    const userId = session.user.id;

    if (action === "create") {
      await repository.createWidget(userId, {
        enabled: true,
        allowedShelves: shelves(String(form.get("shelves") ?? "")),
        showReviews: form.get("reviews") === "on",
        showStats: form.get("stats") === "on",
      });
    } else if (action === "update" && widgetId) {
      await repository.updateWidget(userId, widgetId, {
        allowedShelves: shelves(String(form.get("shelves") ?? "")),
        defaultTheme: theme(String(form.get("theme") ?? "")),
        defaultLayout: layout(String(form.get("layout") ?? "")),
        showReviews: form.get("reviews") === "on",
        showStats: form.get("stats") === "on",
      });
    } else if (action === "toggle" && widgetId) {
      await repository.updateWidget(userId, widgetId, {
        enabled: form.get("enabled") === "1",
      });
    } else if (action === "rotate" && widgetId) {
      await repository.rotateWidget(userId, widgetId);
    } else if (action === "delete" && widgetId) {
      await repository.deleteWidget(userId, widgetId);
    }

    return new Response(null, {
      status: 303,
      headers: { location: "/widget?saved=1", "cache-control": "no-store" },
    });
  } catch {
    return htmlPage(
      "Your widget",
      `<h1>Your widget</h1><p>That change could not be saved.</p><a class="button" href="/widget">Try again</a>`,
      "",
      500,
    );
  }
}

export function shelves(value: string): string[] {
  const unique = new Set<string>();
  for (const part of value.split(",")) {
    const shelf = part.trim();
    if (SHELF.test(shelf)) unique.add(shelf);
    if (unique.size >= MAX_SHELVES) break;
  }
  return [...unique];
}

function theme(value: string): string {
  return ["editorial", "dark", "minimal", "spines"].includes(value)
    ? value
    : "editorial";
}

function layout(value: string): string {
  return ["shelf", "grid", "strip", "currently-reading"].includes(value)
    ? value
    : "shelf";
}
