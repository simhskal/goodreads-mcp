import type {
  BookshelfBook,
  BookshelfLayout,
  BookshelfPayload,
  BookshelfTheme,
} from "./types.js";

export interface RenderState {
  payload?: BookshelfPayload;
  loading: boolean;
  error?: string;
  layout: BookshelfLayout;
  theme: BookshelfTheme;
  showStats: boolean;
  hideBadge: boolean;
  baseUrl: string;
  shelf: string;
}

const SHELF_LABELS: Record<string, string> = {
  "currently-reading": "Currently reading",
  read: "Recently read",
  "to-read": "To read",
};

const SPINE_COLORS = [
  "#a23b33",
  "#3e765f",
  "#c9a77a",
  "#4a5a7a",
  "#7f2b27",
  "#5b6e4f",
];

const STYLES = `
:host{display:block;color:var(--ink);font-family:ui-sans-serif,-apple-system,'Segoe UI',sans-serif;contain:content;-webkit-font-smoothing:antialiased}
*{box-sizing:border-box}
.bookshelf{--ground:#f7f4ee;--surface:#fffdfa;--ink:#171717;--muted:#68645d;--line:#d9d1c4;--accent:#a23b33;padding:16px;border:1px solid var(--line);border-radius:14px;background:var(--ground)}
.bookshelf.theme-dark{--ground:#141210;--surface:#1d1a17;--ink:#f7f4ee;--muted:#a9a196;--line:#332e28;--accent:#e08a7f}
.bookshelf.theme-minimal,.bookshelf.theme-spines{--ground:#fff;--surface:#fff;--ink:#111;--muted:#666;--line:#e5e5e5;--accent:#111}
.bookshelf.theme-spines{--ground:#f7f4ee;--surface:#fffdfa;--ink:#171717;--muted:#68645d;--line:#d9d1c4;--accent:#a23b33}
.head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
.eyebrow{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.badge{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--muted);text-decoration:none;white-space:nowrap}
.badge:hover{color:var(--accent)}
.books{display:flex;gap:14px;margin:0;padding:1px;list-style:none;overflow-x:auto}
.books.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:16px;overflow:visible}
.books.strip{gap:8px}
.book{min-width:0;flex:0 0 auto;width:104px}
.grid .book{width:auto}
.strip .book{width:44px}
.cover{position:relative;width:100%;aspect-ratio:2/3;border-radius:6px;overflow:hidden;background:var(--surface);border:1px solid var(--line)}
.cover img{display:block;width:100%;height:100%;object-fit:cover}
.spine{display:none;width:100%;height:100%;align-items:center;justify-content:center;font-family:Georgia,'Times New Roman',serif;font-size:30px;font-weight:700;color:#fff;background:var(--spine,var(--accent))}
.theme-spines .cover img{display:none}
.theme-spines .spine{display:flex}
.meta{margin-top:7px;min-width:0}
.title{display:block;font-size:12.5px;font-weight:600;line-height:1.32;color:var(--ink);overflow-wrap:anywhere}
.author{display:block;margin-top:2px;font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dots{display:flex;display:flex;gap:3px;margin-top:4px}
.dots i{width:5px;height:5px;border-radius:50%;background:var(--accent)}
.dots i.off{background:var(--line)}
.strip .meta{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.featured{display:flex;gap:16px;align-items:flex-start}
.featured .cover{width:132px;height:198px;flex:0 0 auto}
.featured .title{font-size:16px;font-family:Georgia,'Times New Roman',serif}
.featured .author{font-size:13px;white-space:normal}
.featured .more{margin:14px 0 0;padding:0;list-style:none;display:grid;gap:8px}
.featured .more li{font-size:12px;color:var(--muted);padding-top:8px;border-top:1px solid var(--line)}
.stats{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:11.5px;color:var(--muted)}
.notice{margin:0;padding:16px 2px;font-size:12.5px;color:var(--muted)}
.retry{margin-top:10px;padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);font:inherit;font-size:12px;cursor:pointer}
.skeleton .cover{background:linear-gradient(100deg,var(--surface) 20%,var(--line) 40%,var(--surface) 60%);background-size:220% 100%;animation:shimmer 1.3s linear infinite}
.skeleton .line{height:9px;margin-top:8px;border-radius:4px;background:var(--line)}
.skeleton .line.short{width:55%}
@keyframes shimmer{to{background-position:-120% 0}}
@media (prefers-reduced-motion:reduce){.skeleton .cover{animation:none}.books{scroll-behavior:auto}}
`;

export function renderBookshelf(state: RenderState): string {
  const books = state.payload?.books ?? [];
  return `<style>${STYLES}</style>
<section class="bookshelf theme-${state.theme}" data-layout="${state.layout}" aria-busy="${state.loading}">
  <header class="head">
    <span class="eyebrow">${esc(shelfLabel(state.shelf))}</span>
    ${state.hideBadge ? "" : badge(state.baseUrl)}
  </header>
  <div aria-live="polite">${body(books, state)}</div>
  ${state.showStats ? stats(state.payload) : ""}
</section>`;
}

function body(books: BookshelfBook[], state: RenderState): string {
  if (state.error) {
    return `<p class="notice">${esc(state.error)}</p><button class="retry" type="button">Try again</button>`;
  }
  if (state.loading) return skeleton();
  if (!books.length) return `<p class="notice">No books on this shelf yet.</p>`;
  if (state.layout === "currently-reading") return featured(books);
  return `<ul class="books ${state.layout}">${books
    .map(
      (book) =>
        `<li class="book">${cover(book)}${meta(book, state.layout === "strip")}</li>`,
    )
    .join("")}</ul>`;
}

function featured(books: BookshelfBook[]): string {
  const [first, ...rest] = books;
  if (!first) return `<p class="notice">No books on this shelf yet.</p>`;
  return `<div class="featured">
    <div>${cover(first)}</div>
    <div>${meta(first, false)}</div>
  </div>
  ${
    rest.length
      ? `<ul class="more">${rest
          .slice(0, 3)
          .map((book) => `<li>${esc(book.title)} — ${esc(book.author)}</li>`)
          .join("")}</ul>`
      : ""
  }`;
}

function cover(book: BookshelfBook): string {
  const candidates = covers(book);
  const src = candidates[0] ?? "";
  const fallback = candidates[1] ?? "";
  const alt = `Cover of ${book.title} by ${book.author}`;
  const inner = src
    ? `<img data-cover src="${attr(src)}"${fallback ? ` data-fallback="${attr(fallback)}"` : ""} alt="${attr(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : "";
  const art = `<div class="cover" style="--spine:${spineColor(book.title)}">${inner}<span class="spine" aria-hidden="true" hidden>${esc(
    (book.title.trim()[0] ?? "?").toUpperCase(),
  )}</span></div>`;
  const link = safeUrl(book.goodreadsUrl);
  return link
    ? `<a href="${attr(link)}" target="_blank" rel="noopener noreferrer" style="display:block;text-decoration:none">${art}</a>`
    : art;
}

function meta(book: BookshelfBook, compact: boolean): string {
  const dots = !compact ? rating(book.rating) : "";
  return `<div class="meta"><span class="title">${esc(book.title)}</span><span class="author">${esc(
    book.author,
  )}</span>${dots}</div>`;
}

function rating(value: number | undefined): string {
  if (!value || value <= 0) return "";
  const filled = Math.round(value);
  const dots = Array.from({ length: 5 }, (_, index) =>
    index < filled ? "<i></i>" : '<i class="off"></i>',
  ).join("");
  return `<span class="dots" aria-label="${filled} out of 5 stars">${dots}</span>`;
}

function stats(payload: BookshelfPayload | undefined): string {
  const value = payload?.stats;
  if (!value) return "";
  const parts = [`${value.booksRead} read`];
  if (value.pagesRead) parts.push(`${value.pagesRead.toLocaleString()} pages`);
  if (value.averageRating) parts.push(`${value.averageRating.toFixed(1)} avg`);
  if (value.topAuthors?.[0]) parts.push(value.topAuthors[0].author);
  return `<div class="stats">${parts.map((part) => `<span>${esc(part)}</span>`).join("")}</div>`;
}

function skeleton(): string {
  return `<ul class="books shelf skeleton" aria-hidden="true">${Array.from(
    { length: 4 },
    () =>
      '<li class="book"><div class="cover"></div><div class="line"></div><div class="line short"></div></li>',
  ).join("")}</ul>`;
}

function badge(baseUrl: string): string {
  return `<a class="badge" href="${attr(
    `${baseUrl.replace(/\/+$/, "")}/?ref=widget`,
  )}" target="_blank" rel="noopener noreferrer">Live shelf · Goodreads MCP ↗</a>`;
}

function shelfLabel(shelf: string): string {
  return (
    SHELF_LABELS[shelf] ??
    shelf
      .split("-")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

export function covers(book: BookshelfBook): string[] {
  const list: string[] = [];
  const direct = safeUrl(book.coverUrl);
  if (direct) list.push(direct);
  const isbn = book.isbn13 ?? book.isbn;
  if (isbn && /^[0-9Xx-]{10,17}$/.test(isbn)) {
    list.push(
      `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-M.jpg`,
    );
  }
  return list;
}

function spineColor(title: string): string {
  let total = 0;
  for (const char of title) total = (total * 31 + char.codePointAt(0)!) >>> 0;
  return SPINE_COLORS[total % SPINE_COLORS.length]!;
}

function safeUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function esc(value: string): string {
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

function attr(value: string): string {
  return esc(value);
}
