export function htmlPage(
  title: string,
  content: string,
  script = "",
  status = 200,
): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><style>
    :root{color-scheme:light;--ink:#171717;--muted:#68645d;--faint:#918b81;--paper:#f7f4ee;--surface:#fffdfa;--accent:#a23b33;--line:#d9d1c4;--error:#8b1e1e;--green:#3e765f}
    *{box-sizing:border-box}
    body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 ui-sans-serif,-apple-system,'Segoe UI',sans-serif}
    body::before{position:fixed;z-index:-1;inset:0;background:radial-gradient(circle at 88% 4%,rgba(201,167,122,.24),transparent 25rem);content:"";pointer-events:none}
    main{max-width:42rem;margin:0 auto;padding:clamp(2.2rem,8vw,5rem) 1.25rem}
    h1,h2{font-family:Georgia,'Times New Roman',serif;font-weight:500;letter-spacing:-.045em;line-height:1.02;margin:0 0 1rem}
    h1{font-size:clamp(2.2rem,7vw,3.8rem)}
    h2{font-size:1.6rem}
    p{max-width:36rem;color:var(--muted)}p strong{color:var(--ink)}
    a{color:var(--accent)}
    .card{border-top:2px solid var(--ink);padding-top:1.25rem;margin-top:2rem}
    label{display:block;font-weight:650;margin-top:1.2rem}
    label.check{display:flex;gap:.55rem;align-items:center;font-weight:500;margin-top:1rem}
    input[type=text],input[type=url],input:not([type]),select{display:block;width:100%;margin-top:.4rem;padding:.8rem;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--ink);font:inherit}
    input[type=checkbox]{width:1.05rem;height:1.05rem;accent-color:var(--accent)}
    button,.button{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;margin-top:1.4rem;padding:.8rem 1.1rem;border:1px solid var(--ink);border-radius:9px;background:var(--ink);color:#fff;font:650 .95rem/1 ui-sans-serif,system-ui;text-decoration:none;cursor:pointer}
    button:hover,.button:hover{background:var(--accent);border-color:var(--accent)}
    button.secondary{background:transparent;color:var(--ink)}
    button.danger{background:transparent;color:var(--error);border-color:var(--error)}
    button:disabled{opacity:.55;cursor:wait}
    .note{color:var(--faint);font-size:.9rem}
    .error{color:var(--error);font-weight:700}
    .ok{color:var(--green);font-weight:700}
    .scope{font-family:ui-monospace,monospace}
    pre{margin:.6rem 0 0;padding:.9rem;border:1px solid #3c3832;border-radius:9px;background:#282522;color:#f6f2ea;font-size:.78rem;line-height:1.6;overflow-x:auto;white-space:pre-wrap;overflow-wrap:anywhere}
    .snippet-actions{display:flex;flex-wrap:wrap;gap:.5rem}
    .snippet-actions button{margin-top:.6rem;padding:.5rem .8rem;font-size:.8rem}
    .widget-card{border:1px solid var(--line);border-radius:12px;padding:1.1rem;margin-top:1rem;background:var(--surface)}
    .widget-card header{display:flex;justify-content:space-between;align-items:center;gap:.6rem}
    .widget-card h3{margin:0;font-family:ui-monospace,monospace;font-size:.85rem;font-weight:600;overflow-wrap:anywhere}
    .status{font-size:.75rem;padding:.15rem .5rem;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
    .status.on{color:var(--green);border-color:var(--green)}
    .row{display:grid;grid-template-columns:1fr 1fr;gap:.7rem}
    .actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.8rem}
    .actions button{margin-top:0;padding:.5rem .8rem;font-size:.8rem}
    @media(max-width:520px){.row{grid-template-columns:1fr}}
    </style></head><body><main>${content}</main>${script ? `<script>${script}</script>` : ""}</body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    },
  );
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char]!,
  );
}

export function oauthQuery(request: Request): string {
  const url = new URL(request.url);
  // Older redirects wrapped the signed query in one parameter. Better Auth
  // now puts that signed query on the page URL itself (`/sign-in?client_id=…&sig=…`).
  const explicit = url.searchParams.get("oauth_query");
  const value = explicit || url.search.replace(/^\?/, "");
  if (!value) throw new Error("The OAuth request is missing or expired.");
  return value;
}

export function jsonForScript(value: string): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
