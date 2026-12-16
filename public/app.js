const SHELF_LABELS = {
  "currently-reading": "Currently reading",
  read: "Recently read",
  "to-read": "To read",
};

const SPINE_COLORS = [
  "#a2432f",
  "#2c6468",
  "#c08a2a",
  "#3e4a7c",
  "#8c3a2b",
  "#1c474c",
];

const state = {
  name: "",
  source: "",
  widget: null,
  demoKey: "systems",
  books: [],
  stats: null,
  brief: null,
  toRead: [],
  busy: false,
};

const $ = (selector) => document.querySelector(selector);

const previewBody = $("#preview-body");
const previewStats = $("#preview-stats");
const previewNote = $("#preview-note");
const previewShelfLabel = $("#preview-shelf-label");
const previewSource = $("#preview-source");
const formNote = $("#form-note");
const trace = $("#prompt-trace");
const answer = $("#prompt-answer");

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Goodreads serves shelf RSS only with the owner's private feed key, so a
// live library loads through a widget id from /connect, not a profile URL.
function parseWidgetId(value) {
  const match = /\bw_[A-Za-z0-9_-]{20,64}\b/.exec(value.trim());
  return match ? match[0] : null;
}

function spineColor(title) {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return SPINE_COLORS[hash % SPINE_COLORS.length];
}

function statsFor(books) {
  const read = books.filter((book) => book.shelf === "read");
  const rated = read.filter((book) => book.rating > 0);
  const counts = new Map();
  for (const book of read)
    counts.set(book.author, (counts.get(book.author) ?? 0) + 1);
  const topAuthors = [...counts]
    .map(([author, count]) => ({ author, count }))
    .sort((a, b) => b.count - a.count || a.author.localeCompare(b.author));
  return {
    booksRead: read.length,
    pagesRead: read.reduce((total, book) => total + (book.pages ?? 0), 0),
    ratedBooks: rated.length,
    averageRating: rated.length
      ? rated.reduce((total, book) => total + book.rating, 0) / rated.length
      : undefined,
    authors: counts.size,
    topAuthors,
  };
}

function briefFor(stats) {
  const favorite = state.books
    .filter((book) => book.rating >= 5)
    .slice(0, 3)
    .map((book) => `- *${book.title}* by ${book.author} — ${book.rating}/5`)
    .join("\n");
  const recent = state.books
    .filter((book) => book.shelf === "read")
    .slice(0, 3)
    .map((book) => `- *${book.title}* by ${book.author}`)
    .join("\n");
  const top = stats.topAuthors[0];
  return [
    "# Reading Brief",
    "",
    `I finished ${stats.booksRead} book${stats.booksRead === 1 ? "" : "s"}${
      stats.pagesRead ? ` and ${stats.pagesRead.toLocaleString()} pages` : ""
    }.`,
    stats.averageRating
      ? `My average rating was ${stats.averageRating.toFixed(1)}/5 across ${stats.ratedBooks} rated book${stats.ratedBooks === 1 ? "" : "s"}.`
      : "I have not rated any finished books yet.",
    top
      ? `The author I returned to most was ${top.author} (${top.count} books).`
      : "",
    "",
    "## Favorites",
    favorite || "- No five-star books yet.",
    "",
    "## Most recent",
    recent || "- No finished books yet.",
  ]
    .filter(Boolean)
    .join("\n");
}

function setState({
  name,
  source,
  widget = null,
  demoKey = "systems",
  books,
  stats,
  brief,
  toRead,
}) {
  state.name = name;
  state.source = source;
  state.widget = widget;
  state.demoKey = demoKey;
  state.books = books;
  state.stats = stats ?? statsFor(books);
  state.brief = brief ?? { markdown: briefFor(state.stats) };
  state.toRead = toRead ?? books.filter((book) => book.shelf === "to-read");
  renderPreview();
  startTour();
  window.dispatchEvent(
    new CustomEvent("librarychange", {
      detail: {
        widget: state.widget,
        source: state.source,
        demoKey: state.demoKey,
      },
    }),
  );
}

function renderPreview() {
  previewShelfLabel.textContent = state.name || "A sample library";
  previewSource.textContent = state.source === "live" ? "your library" : "demo";
  previewBody.replaceChildren();

  const reading =
    state.books.filter((book) => book.shelf === "currently-reading").length > 0
      ? state.books.filter((book) => book.shelf === "currently-reading")
      : state.books.filter((book) => book.shelf === "read").slice(0, 6);

  if (!reading.length) {
    previewBody.append(
      element("p", "preview-placeholder", "No books on this shelf yet."),
    );
  } else {
    const list = element("ul", "preview-books");
    for (const book of reading.slice(0, 6)) list.append(bookCard(book));
    previewBody.append(list);
  }

  const stats = state.stats;
  previewStats.replaceChildren();
  if (stats) {
    addStat(previewStats, String(stats.booksRead), "read");
    if (stats.pagesRead)
      addStat(previewStats, stats.pagesRead.toLocaleString(), "pages");
    if (stats.averageRating)
      addStat(previewStats, stats.averageRating.toFixed(1), "avg rating");
    if (stats.topAuthors[0])
      addStat(previewStats, stats.topAuthors[0].author, "most read");
  }
  previewStats.hidden = !stats;

  const toRead = state.toRead.length;
  previewNote.hidden = !toRead;
  if (toRead) {
    previewNote.textContent = `${toRead} book${toRead === 1 ? "" : "s"} waiting on your to-read shelf.`;
  }
}

function addStat(container, value, label) {
  const wrap = element("span");
  wrap.append(
    element("strong", "", value),
    document.createTextNode(` ${label}`),
  );
  container.append(wrap);
}

function bookCard(book) {
  const item = element("li", "preview-book");
  const cover = element("div", "preview-cover");
  cover.style.background = spineColor(book.title);
  if (book.coverUrl) {
    const image = document.createElement("img");
    image.src = book.coverUrl;
    image.alt = `Cover of ${book.title} by ${book.author}`;
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.remove();
      cover.textContent = (book.title[0] ?? "?").toUpperCase();
    });
    cover.append(image);
  } else {
    cover.textContent = (book.title[0] ?? "?").toUpperCase();
  }
  item.append(cover, element("span", "preview-title", book.title));
  item.append(element("span", "preview-author", book.author));
  return item;
}

function resetAnswer() {
  trace.replaceChildren(
    element("span", "trace-line muted", "Ready for a question."),
  );
  answer.replaceChildren(
    element(
      "p",
      "preview-placeholder",
      "Choose a question to see the tool trace and the answer.",
    ),
  );
}

function ask(prompt) {
  if (!state.books.length) {
    answer.replaceChildren(
      element(
        "p",
        "preview-placeholder",
        "Load a library first, then ask again.",
      ),
    );
    return;
  }
  document.querySelectorAll(".prompt").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.prompt === prompt);
  });

  const tools = {
    next: ["get_reading_list to-read", "search_library"],
    brief: ["reading_brief", "reading_stats"],
    five: ["search_library", "get_reading_list read"],
    authors: ["reading_stats"],
  }[prompt];
  trace.replaceChildren(
    ...tools.map((tool) => element("span", "trace-line", tool)),
  );

  answer.replaceChildren(...answerNodes(prompt));
  answer.scrollTop = 0;
}

function answerNodes(prompt) {
  if (prompt === "brief") {
    return [
      element("h3", "", state.brief.title ?? "Reading Brief"),
      element("pre", "", state.brief.markdown),
    ];
  }

  if (prompt === "authors") {
    const top = state.stats.topAuthors.slice(0, 5);
    return [
      element("h3", "", "The authors you return to"),
      list(
        top.map(
          ({ author, count }) =>
            `${author} — ${count} book${count === 1 ? "" : "s"}`,
        ),
      ),
    ];
  }

  if (prompt === "five") {
    const fiveStars = state.books.filter((book) => book.rating >= 5);
    if (!fiveStars.length) {
      return [element("p", "", "You have not rated any books five stars yet.")];
    }
    const counts = new Map();
    for (const book of fiveStars)
      counts.set(book.author, (counts.get(book.author) ?? 0) + 1);
    const repeated = [...counts]
      .filter(([, count]) => count > 1)
      .map(([author, count]) => `${author} (${count} five-star books)`);
    return [
      element("h3", "", `${fiveStars.length} five-star books`),
      list(
        fiveStars.slice(0, 5).map((book) => `${book.title} — ${book.author}`),
      ),
      element(
        "p",
        "",
        repeated.length
          ? `The author you rate five stars most often: ${repeated.join(", ")}.`
          : "No author appears twice among your five-star books yet.",
      ),
    ];
  }

  const next = [...state.toRead]
    .sort((a, b) => (b.averageRating ?? 0) - (a.averageRating ?? 0))
    .slice(0, 3);
  if (!next.length) {
    return [
      element(
        "p",
        "",
        "Your to-read shelf is empty, so there is nothing queued to suggest.",
      ),
    ];
  }
  const favorite = state.stats.topAuthors[0];
  return [
    element("h3", "", `Start with ${next[0].title}`),
    element(
      "p",
      "",
      `${next[0].author} · average rating ${next[0].averageRating ?? "unknown"}${
        favorite
          ? ` · you read ${favorite.count} books by ${favorite.author}`
          : ""
      }`,
    ),
    element("p", "", "Also on your to-read shelf:"),
    list(next.slice(1).map((book) => `${book.title} — ${book.author}`)),
  ];
}

function list(items) {
  const node = element("ul");
  for (const item of items) node.append(element("li", "", item));
  return node;
}

function setNote(message, isError = false) {
  formNote.textContent = message;
  formNote.classList.toggle("error", isError);
}

async function loadDemo(key) {
  if (state.busy) return;
  markChip(key);
  setNote("Loading a sample library…");
  try {
    const response = await fetch(`/demo/${key}.json`);
    if (!response.ok) throw new Error("Sample not found.");
    const library = await response.json();
    setState({
      name: library.name,
      source: "demo",
      demoKey: key,
      books: library.books,
      brief: undefined,
    });
    setNote("This is invented sample data. Paste your profile for real books.");
  } catch {
    setNote("That sample could not be loaded.", true);
  }
}

async function loadLive(widgetId, selectedShelf) {
  if (state.busy) return;
  state.busy = true;
  const submit = $("#try-form button");
  submit.disabled = true;
  setNote("Reading your shared shelves…");
  try {
    // A widget may share only some shelves; each one loads independently.
    const extraShelf =
      selectedShelf &&
      /^[A-Za-z0-9_-]{1,64}$/.test(selectedShelf) &&
      !["read", "currently-reading", "to-read"].includes(selectedShelf);
    const [read, current, toRead, extra] = await Promise.all([
      preview(widgetId, "read", 100).catch(() => null),
      preview(widgetId, "currently-reading", 12).catch(() => null),
      preview(widgetId, "to-read", 20).catch(() => null),
      extraShelf
        ? preview(widgetId, selectedShelf, 20).catch(() => null)
        : null,
    ]);
    if (!read && !current && !toRead && !extra) throw new Error("unavailable");
    const books = [
      ...(current?.books ?? []),
      ...(read?.books ?? []),
      ...(toRead?.books ?? []),
      ...(!read && !current && !toRead ? (extra?.books ?? []) : []),
    ];
    if (!books.length)
      throw new Error("No books were found on the shelves this widget shares.");
    setState({
      name: "Your library",
      source: "live",
      widget: widgetId,
      books,
      stats: read?.stats,
      brief: read?.brief,
      toRead: toRead?.books ?? [],
    });
    setNote("Loaded the shelves your widget shares.");
    document
      .querySelectorAll(".chip")
      .forEach((chip) => chip.classList.remove("is-active"));
  } catch (error) {
    setNote(
      error.message === "No books were found on the shelves this widget shares."
        ? error.message
        : "That widget could not be loaded. Check that it is turned on at /connect and shares at least one shelf.",
      true,
    );
  } finally {
    state.busy = false;
    submit.disabled = false;
  }
}

function preview(widgetId, shelf, limit) {
  const params = new URLSearchParams({
    widget: widgetId,
    shelf,
    limit: String(limit),
  });
  return fetch(`/api/v1/preview?${params.toString()}`).then(
    async (response) => {
      if (!response.ok) throw new Error("Shelf unavailable.");
      return response.json();
    },
  );
}

function markChip(key) {
  document.querySelectorAll(".chip").forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.demo === key);
  });
}

$("#try-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const widgetId = parseWidgetId($("#widget-id").value);
  if (!widgetId) {
    setNote(
      "Paste the widget id that starts with w_. Connect at /connect to get one.",
      true,
    );
    return;
  }
  loadLive(widgetId);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => loadDemo(chip.dataset.demo));
});

// Show the first question as soon as a library loads, then step through the
// rest so visitors see each question's tool calls. A line fills under the
// active question; when its animation ends the next question is shown, so the
// line and the timing can't drift apart. Picking a question holds the tour on
// it until the visitor clicks or tabs elsewhere; hovering, focusing, or
// scrolling away pauses the line.
const promptList = $("#prompt-buttons");
const tourPrompts = [...promptList.querySelectorAll(".prompt")].map(
  (button) => button.dataset.prompt,
);
const tour = { index: 0, held: false, hovered: false, focused: false };
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function runTour() {
  promptList.classList.remove("is-touring");
  if (tour.held || reduceMotion.matches || !state.books.length) return;
  void promptList.offsetWidth; // restart the line on the active question
  promptList.classList.add("is-touring");
}

function startTour() {
  tour.held = false;
  if (!state.books.length) {
    promptList.classList.remove("is-touring");
    resetAnswer();
    return;
  }
  tour.index = 0;
  ask(tourPrompts[0]);
  runTour();
}

function resumeTour() {
  if (!tour.held) return;
  tour.held = false;
  runTour();
}

function updateTourPause(onScreen = !promptList.classList.contains("is-away")) {
  promptList.classList.toggle("is-away", !onScreen);
  promptList.classList.toggle(
    "is-paused",
    tour.hovered || tour.focused || !onScreen,
  );
}

promptList.addEventListener("animationend", (event) => {
  if (
    event.animationName !== "tour-progress" ||
    !promptList.classList.contains("is-touring")
  ) {
    return;
  }
  tour.index = (tour.index + 1) % tourPrompts.length;
  ask(tourPrompts[tour.index]);
});
promptList.addEventListener("pointerenter", () => {
  tour.hovered = true;
  updateTourPause();
});
promptList.addEventListener("pointerleave", () => {
  tour.hovered = false;
  updateTourPause();
});
promptList.addEventListener("focusin", () => {
  tour.focused = true;
  updateTourPause();
});
promptList.addEventListener("focusout", (event) => {
  if (promptList.contains(event.relatedTarget)) return;
  tour.focused = false;
  updateTourPause();
  // Tabbing to something else resumes; switching windows (no target) doesn't.
  if (event.relatedTarget) resumeTour();
});
document.addEventListener("pointerdown", (event) => {
  if (!promptList.contains(event.target)) resumeTour();
});
new IntersectionObserver(([entry]) => {
  updateTourPause(entry.isIntersecting);
}).observe(promptList);

promptList.querySelectorAll(".prompt").forEach((button) => {
  button.addEventListener("click", () => {
    tour.held = true;
    tour.index = tourPrompts.indexOf(button.dataset.prompt);
    promptList.classList.remove("is-touring");
    ask(button.dataset.prompt);
  });
});

const CLIENTS = {
  claude: {
    title: "Claude",
    copy: "Add Goodreads as a custom connector, then sign in and paste your profile URL.",
    href: "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Goodreads&connectorUrl=https%3A%2F%2Fgoodreads-mcp-chi.vercel.app%2Foauth%2Fmcp",
    action: "Add to Claude ↗",
    config: "https://goodreads-mcp-chi.vercel.app/oauth/mcp",
  },
  cursor: {
    title: "Cursor",
    copy: "Install the MCP server with one link, then sign in through the browser.",
    href: "https://cursor.com/install-mcp?name=goodreads&config=eyJ1cmwiOiJodHRwczovL2dvb2RyZWFkcy1tY3AtY2hpLnZlcmNlbC5hcHAvb2F1dGgvbWNwIn0%3D",
    action: "Add to Cursor ↗",
    config: "https://goodreads-mcp-chi.vercel.app/oauth/mcp",
  },
  code: {
    title: "Claude Code",
    copy: "Run both commands in a terminal. Your client stores the OAuth token.",
    config:
      "claude mcp add --transport http goodreads https://goodreads-mcp-chi.vercel.app/oauth/mcp\nclaude mcp login goodreads",
  },
  codex: {
    title: "Codex",
    copy: "Register the hosted server, then sign in once.",
    config:
      "codex mcp add goodreads --url https://goodreads-mcp-chi.vercel.app/oauth/mcp\ncodex mcp login goodreads",
  },
  local: {
    title: "Local only",
    copy: "Keep the library on your machine. A CSV export alone is enough.",
    config: "npx -y @organized-chaos/goodreads-mcp",
  },
};

function selectClient(key) {
  const client = CLIENTS[key];
  const panel = $("#client-panel");
  const copy = $("#client-copy");
  copy.replaceChildren(
    element("h3", "", client.title),
    element("p", "", client.copy),
  );
  if (client.href) {
    const link = element("a", "button", client.action);
    link.href = client.href;
    link.target = "_blank";
    link.rel = "noreferrer";
    copy.append(link);
  }
  panel.querySelector("pre code").textContent = client.config;
  document.querySelectorAll("[data-client]").forEach((tab) => {
    const active = tab.dataset.client === key;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
}

document.querySelectorAll("[data-client]").forEach((tab) => {
  tab.addEventListener("click", () => selectClient(tab.dataset.client));
});

document.querySelectorAll("[data-copy-target]").forEach((button) => {
  button.addEventListener("click", async () => {
    const source = document.getElementById(button.dataset.copyTarget);
    await navigator.clipboard.writeText(source.textContent);
    const label = button.textContent;
    button.textContent = "Copied";
    window.setTimeout(() => {
      button.textContent = label;
    }, 1400);
  });
});

const linkedWidget = parseWidgetId(
  new URLSearchParams(location.search).get("widget") ?? "",
);
if (linkedWidget) {
  $("#widget-id").value = linkedWidget;
  loadLive(linkedWidget, new URLSearchParams(location.search).get("shelf"));
} else {
  loadDemo("systems");
}
