const HOST = "https://goodreads-mcp-chi.vercel.app";
const STORAGE_KEY = "goodreads-widget-config-v1";
const CARD_THEMES = new Set(["editorial", "dark", "minimal"]);
// Hosts the widget loads from, for sites that set a Content-Security-Policy.
const IMAGE_HOSTS = [
  "https://covers.openlibrary.org",
  "https://i.gr-assets.com",
  "https://images.gr-assets.com",
  "https://images-na.ssl-images-amazon.com",
  "https://m.media-amazon.com",
];

const widget = document.getElementById("studio-widget");
const code = document.getElementById("studio-code");
const note = document.getElementById("studio-note");
const stage = document.getElementById("studio-stage");
const limitValue = document.getElementById("studio-limit-value");

const controls = {
  shelf: document.getElementById("studio-shelf"),
  layout: document.getElementById("studio-layout"),
  theme: document.getElementById("studio-theme"),
  limit: document.getElementById("studio-limit"),
  stats: document.getElementById("studio-stats"),
  badge: document.getElementById("studio-badge"),
};

const live = { widget: null, source: "demo", demoKey: "systems" };
let codeTab = "html";

const config = {
  shelf: "read",
  layout: "shelf",
  theme: "editorial",
  limit: 6,
  stats: true,
  badge: false,
};

load();
readDeepLink();
syncControls();
apply();

controls.shelf.addEventListener("change", update);
controls.layout.addEventListener("change", update);
controls.theme.addEventListener("change", update);
controls.limit.addEventListener("input", update);
controls.stats.addEventListener("change", update);
controls.badge.addEventListener("change", update);
document
  .getElementById("studio-copy")
  .addEventListener("click", (event) =>
    copyText(event.currentTarget, code.textContent),
  );
document
  .getElementById("studio-agent-copy")
  .addEventListener("click", (event) =>
    copyText(event.currentTarget, agentPrompt()),
  );

// Hover or keyboard focus slides the embed code over the widget; the button
// opens it on touch screens, where there is no hover.
const codeToggle = document.getElementById("studio-code-toggle");
codeToggle.addEventListener("click", () => {
  const open = !stage.classList.contains("is-open");
  stage.classList.toggle("is-open", open);
  codeToggle.setAttribute("aria-expanded", String(open));
  codeToggle.textContent = open ? "Close" : "Add to your site";
});

document.querySelectorAll("#studio-code-tabs .tab").forEach((tab) => {
  tab.addEventListener("click", () => selectCode(tab.dataset.code));
});

const backdropButtons = document.querySelectorAll(
  ".backdrop-toggle [data-backdrop]",
);
// The backdrop follows the site theme until the reader picks one.
let backdropPicked = false;
const setBackdrop = (backdrop) => {
  stage.dataset.backdrop = backdrop;
  backdropButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.backdrop === backdrop);
  });
};
backdropButtons.forEach((button) => {
  button.addEventListener("click", () => {
    backdropPicked = true;
    setBackdrop(button.dataset.backdrop);
  });
});
setBackdrop(
  document.documentElement.dataset.theme === "dark" ? "dark" : "light",
);
document.addEventListener("themechange", (event) => {
  if (!backdropPicked) setBackdrop(event.detail === "dark" ? "dark" : "light");
});

window.addEventListener("librarychange", (event) => {
  const detail = event.detail ?? {};
  live.widget = detail.widget ?? null;
  live.source = detail.source ?? "demo";
  live.demoKey = detail.demoKey ?? "systems";
  apply();
});

function update() {
  config.shelf = controls.shelf.value;
  config.layout = controls.layout.value;
  config.theme = controls.theme.value;
  config.limit = Number(controls.limit.value);
  config.stats = controls.stats.checked;
  config.badge = controls.badge.checked;
  limitValue.textContent = String(config.limit);
  apply();
}

function apply() {
  widget.setAttribute("shelf", config.shelf);
  widget.setAttribute("layout", config.layout);
  widget.setAttribute("theme", config.theme);
  widget.setAttribute("limit", String(config.limit));
  widget.toggleAttribute("show-stats", config.stats);
  widget.toggleAttribute("hide-badge", config.badge);

  if (live.widget) {
    widget.setAttribute("widget", live.widget);
    widget.removeAttribute("demo");
  } else {
    widget.removeAttribute("widget");
    widget.setAttribute("demo", `/demo/${live.demoKey}.json`);
  }

  note.innerHTML = live.widget
    ? "Showing the shelves your widget shares."
    : 'Showing a sample shelf. <a href="/connect">Connect once</a> to get a widget id for your own shelves.';

  renderCode();
  persist();
  syncUrl();
}

function identity() {
  if (live.widget) {
    return {
      attribute: `widget="${live.widget}"`,
      widget: live.widget,
      demo: false,
    };
  }
  const demo = `/demo/${live.demoKey}.json`;
  return { attribute: `demo="${HOST}${demo}"`, widget: null, demo: true };
}

function attributes() {
  const parts = [
    identity().attribute,
    `shelf="${config.shelf}"`,
    `layout="${config.layout}"`,
    `theme="${config.theme}"`,
    `limit="${config.limit}"`,
  ];
  if (config.stats) parts.push("show-stats");
  if (config.badge) parts.push("hide-badge");
  return parts.join(" ");
}

function renderCode() {
  code.textContent = snippets()[codeTab];
}

function snippets() {
  const id = identity();
  const widgetId = id.widget ?? "YOUR_WIDGET_ID";
  const cardTheme = CARD_THEMES.has(config.theme) ? config.theme : "editorial";
  const label = config.shelf === "read" ? "Recently read" : "Currently reading";

  return {
    html: `<script type="module" src="${HOST}/sdk/v1/goodreads-shelf.js"></script>
<goodreads-shelf ${attributes()}></goodreads-shelf>`,
    react: `import { GoodreadsShelf } from "@organized-chaos/goodreads-widget/react";

<GoodreadsShelf ${id.attribute} shelf="${config.shelf}" layout="${config.layout}" theme="${config.theme}" limit={${config.limit}}${config.stats ? " showStats" : ""}${config.badge ? " hideBadge" : ""} />`,
    readme: `[![${label}](${HOST}/api/v1/card.svg?widget=${widgetId}&shelf=${config.shelf}&theme=${cardTheme})](${HOST})`,
    json: `${HOST}/api/v1/widget/${widgetId}?shelf=${config.shelf}&limit=${config.limit}`,
  };
}

function selectCode(tab) {
  codeTab = tab;
  document.querySelectorAll("#studio-code-tabs .tab").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.code === tab);
  });
  renderCode();
}

// A prompt a coding agent can act on in the reader's own site repo.
function agentPrompt() {
  const id = identity();
  const lines = [
    "Add my Goodreads bookshelf widget to this website.",
    "",
    "1. Load the widget script once, on the page that shows the shelf or site-wide:",
    `   <script type="module" src="${HOST}/sdk/v1/goodreads-shelf.js"></script>`,
    "2. Put this element where the shelf should appear:",
    `   <goodreads-shelf ${attributes()}></goodreads-shelf>`,
    "",
    "How to do it:",
    "- Follow this project's framework and conventions. <goodreads-shelf> is a standard web component, so in React, Next.js, Vue, Svelte or Astro render it as-is and load the script the way the framework loads third-party scripts. Don't install an npm package for it.",
    "- Keep the attributes exactly as written; they are the shelf, layout and theme I chose.",
    "- If it isn't obvious where the shelf belongs (an about, now or reading page is a good fit), ask me before picking.",
    `- If the site sets a Content-Security-Policy, allow ${HOST} in script-src and connect-src, and ${[HOST, ...IMAGE_HOSTS].join(" ")} in img-src.`,
    "- Run the site locally, check the shelf renders with book covers, then show me the diff.",
  ];
  if (id.demo) {
    lines.push(
      "",
      `This uses a sample shelf for now. Once I connect at ${HOST}/connect I'll get a widget id; then replace the demo="…" attribute with widget="w_…".`,
    );
  }
  return lines.join("\n");
}

async function copyText(button, text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return;
  }
  const label = button.textContent;
  button.textContent = "Copied";
  window.setTimeout(() => {
    button.textContent = label;
  }, 1400);
}

function syncControls() {
  if (
    ![...controls.shelf.options].some((option) => option.value === config.shelf)
  ) {
    controls.shelf.add(new Option(config.shelf, config.shelf));
  }
  controls.shelf.value = config.shelf;
  controls.layout.value = config.layout;
  controls.theme.value = config.theme;
  controls.limit.value = String(config.limit);
  controls.stats.checked = config.stats;
  controls.badge.checked = config.badge;
  limitValue.textContent = String(config.limit);
}

function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    Object.assign(config, validate(stored));
  } catch {
    // A blocked or malformed store falls back to defaults.
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Private mode can reject writes; the studio still works.
  }
}

function readDeepLink() {
  const params = new URLSearchParams(location.search);
  const linked = params.get("widget");
  if (linked && /^w_[A-Za-z0-9_-]{20,64}$/.test(linked)) live.widget = linked;
  Object.assign(config, validate(Object.fromEntries(params)));
}

function syncUrl() {
  const params = new URLSearchParams();
  if (live.widget) params.set("widget", live.widget);
  params.set("shelf", config.shelf);
  params.set("layout", config.layout);
  params.set("theme", config.theme);
  params.set("limit", String(config.limit));
  params.set("stats", config.stats ? "1" : "0");
  params.set("badge", config.badge ? "1" : "0");
  const suffix = location.hash === "#studio" ? "#studio" : "";
  history.replaceState(null, "", `?${params.toString()}${suffix}`);
}

function validate(value) {
  const out = {};
  if (
    typeof value.shelf === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(value.shelf)
  ) {
    out.shelf = value.shelf;
  }
  if (["shelf", "grid", "strip", "currently-reading"].includes(value.layout)) {
    out.layout = value.layout;
  }
  if (["editorial", "dark", "minimal", "spines"].includes(value.theme)) {
    out.theme = value.theme;
  }
  const limit = Number(value.limit);
  if (Number.isFinite(limit))
    out.limit = Math.min(
      Math.max(Math.trunc(limit), 1),
      Number(controls.limit.max),
    );
  if (value.stats === "1" || value.stats === true) out.stats = true;
  if (value.stats === "0" || value.stats === false) out.stats = false;
  if (value.badge === "1" || value.badge === true) out.badge = true;
  if (value.badge === "0" || value.badge === false) out.badge = false;
  return out;
}
