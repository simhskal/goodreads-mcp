const HOST = "https://goodreads-mcp-chi.vercel.app";
const STORAGE_KEY = "goodreads-widget-config-v1";
const CARD_THEMES = new Set(["editorial", "dark", "minimal"]);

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

const live = { user: null, source: "demo", demoKey: "systems" };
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
document.getElementById("studio-copy").addEventListener("click", copy);

document.querySelectorAll("#studio-code-tabs .tab").forEach((tab) => {
  tab.addEventListener("click", () => selectCode(tab.dataset.code));
});

document.querySelectorAll("[data-backdrop]").forEach((button) => {
  button.addEventListener("click", () => {
    stage.dataset.backdrop = button.dataset.backdrop;
    document.querySelectorAll("[data-backdrop]").forEach((other) => {
      other.classList.toggle("is-active", other === button);
    });
  });
});

window.addEventListener("librarychange", (event) => {
  const detail = event.detail ?? {};
  live.user = detail.user ?? null;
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

  if (live.user) {
    widget.setAttribute("user", live.user);
    widget.removeAttribute("demo");
  } else {
    widget.removeAttribute("user");
    widget.setAttribute("demo", `/demo/${live.demoKey}.json`);
  }

  note.innerHTML = live.user
    ? 'Showing your public library. <a href="#setup">Connect once</a> for private shelves, full CSV history, and stats.'
    : 'Public shelves work without an account. <a href="#setup">Connect once</a> for private shelves, full CSV history, and stats.';

  renderCode();
  persist();
  syncUrl();
}

function identity() {
  if (live.user) {
    return { attribute: `user="${live.user}"`, user: live.user, demo: false };
  }
  const demo = `/demo/${live.demoKey}.json`;
  return { attribute: `demo="${HOST}${demo}"`, user: null, demo: true };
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
  const user = id.user ?? "YOUR_ID";
  const cardTheme = CARD_THEMES.has(config.theme) ? config.theme : "editorial";
  const label = config.shelf === "read" ? "Recently read" : "Currently reading";

  return {
    html: `<script type="module" src="${HOST}/sdk/v1/goodreads-shelf.js"></script>
<goodreads-shelf ${attributes()}></goodreads-shelf>`,
    react: `import { GoodreadsShelf } from "@organized-chaos/goodreads-widget/react";

<GoodreadsShelf ${id.attribute} shelf="${config.shelf}" layout="${config.layout}" theme="${config.theme}" limit={${config.limit}}${config.stats ? " showStats" : ""}${config.badge ? " hideBadge" : ""} />`,
    readme: `[![${label}](${HOST}/api/v1/card.svg?user=${user}&shelf=${config.shelf}&theme=${cardTheme})](${HOST})`,
    json: `${HOST}/api/v1/widget/public?user=${user}&shelf=${config.shelf}&limit=${config.limit}`,
  };
}

function selectCode(tab) {
  codeTab = tab;
  document.querySelectorAll("#studio-code-tabs .tab").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.code === tab);
  });
  renderCode();
}

async function copy() {
  const button = document.getElementById("studio-copy");
  await navigator.clipboard.writeText(code.textContent);
  const label = button.textContent;
  button.textContent = "Copied";
  window.setTimeout(() => {
    button.textContent = label;
  }, 1400);
}

function syncControls() {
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
  const user = params.get("user");
  if (user && /^\d{1,20}$/.test(user)) live.user = user;
  Object.assign(config, validate(Object.fromEntries(params)));
}

function syncUrl() {
  const params = new URLSearchParams();
  if (live.user) params.set("user", live.user);
  params.set("shelf", config.shelf);
  params.set("layout", config.layout);
  params.set("theme", config.theme);
  params.set("limit", String(config.limit));
  if (config.stats) params.set("stats", "1");
  if (config.badge) params.set("badge", "1");
  const suffix = location.hash === "#studio" ? "#studio" : "";
  history.replaceState(null, "", `?${params.toString()}${suffix}`);
}

function validate(value) {
  const out = {};
  if (
    ["currently-reading", "read", "to-read", "favorites"].includes(value.shelf)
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
    out.limit = Math.min(Math.max(Math.trunc(limit), 1), 20);
  if (value.stats === "1" || value.stats === true) out.stats = true;
  if (value.stats === "0" || value.stats === false) out.stats = false;
  if (value.badge === "1" || value.badge === true) out.badge = true;
  if (value.badge === "0" || value.badge === false) out.badge = false;
  return out;
}
