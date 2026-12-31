import {
  MAX_CSV_BYTES,
  parseGoodreadsCsv,
} from "@organized-chaos/goodreads-mcp-core";
import {
  FORMATS,
  renderPile,
  renderStackImage,
  type StackFormat,
} from "./art.js";
import { chapters, formatInches, landmark, summary } from "./chapters.js";
import { demoBooks } from "./demo.js";
import {
  buildStack,
  defaultStackYear,
  PAGES_PER_INCH,
  stackYears,
  undatedCount,
  type Stack,
  type StackBook,
} from "./stack.js";

type Source = "demo" | "export" | "shared";

/** What the server puts on the page for /stacked/<widget id>. */
interface SharedData {
  error?: string;
  widgetId?: string;
  year?: number;
  years?: number[];
  partial?: boolean;
  books?: StackBook[];
}

interface View {
  source: Source;
  stack: Stack;
  years: number[];
  notes: string[];
}

const DROP_MS = 1500;
let exported: StackBook[] = [];
let current: View;

start();

function start(): void {
  const shared = readShared();
  wireExport();
  wireSharing(shared.widgetId);
  if (shared.books && shared.year) {
    show({
      source: "shared",
      stack: buildStack(shared.books, shared.year),
      years: shared.years ?? [],
      notes: shared.partial
        ? [
            "Goodreads’ live feed only carries the latest 100 books, so this stack may be missing some.",
          ]
        : [],
    });
    return;
  }
  if (shared.error) {
    byId("alert").textContent = `${shared.error} Here is an invented one.`;
  }
  const year = defaultStackYear([]);
  show({
    source: "demo",
    stack: buildStack(demoBooks(year), year),
    years: [],
    notes: ["An invented reader’s year. Drop in your export to see yours."],
  });
}

function show(view: View): void {
  current = view;
  const { stack } = view;
  document.body.dataset.source = view.source;
  byId("year").textContent = `${stack.year},`;
  byId("height").textContent = stack.inches
    ? `${formatInches(stack.inches)} inches tall`
    : "";
  const beaten = landmark(stack.inches);
  byId("landmark").textContent = beaten ? `Taller than ${beaten}.` : "";
  byId("summary").textContent = stack.books.length
    ? summary(stack)
    : `No books with a ${stack.year} finish date.`;

  const pile = byId("pile");
  pile.innerHTML = renderPile(stack);
  // However tall the stack, it lands in about the same time.
  const step = Math.min(90, DROP_MS / Math.max(stack.books.length, 1));
  pile.style.setProperty("--step", `${step}ms`);

  byId("chapters").replaceChildren(...chapters(stack).map(chapterElement));
  watchChapters();
  showYears(view);
  byId("notes").replaceChildren(
    ...notes(view).map((note) => element("p", note)),
  );
  byId("share").hidden = !stack.books.length;
  const preview = byId<HTMLImageElement>("preview");
  void imageUrl(stack, "post").then((url) => {
    if (current === view) preview.src = url;
  });
}

function chapterElement(chapter: ReturnType<typeof chapters>[number]) {
  const section = document.createElement("section");
  section.className = "chapter";
  section.dataset.books = chapter.books.join(",");
  section.append(
    element("p", chapter.kicker, "kicker"),
    element("h2", chapter.title),
    element("p", chapter.body),
  );
  return section;
}

/** Pulls the books a chapter is about out of the pile while it is on screen. */
function watchChapters(): void {
  const pile = byId("pile");
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        target.classList.toggle("current", isIntersecting);
      }
      const active = document.querySelector<HTMLElement>(".chapter.current");
      const picked = new Set(active?.dataset.books?.split(",") ?? []);
      picked.delete("");
      pile.classList.toggle("picking", picked.size > 0);
      for (const book of pile.querySelectorAll<SVGElement>(".book")) {
        book.classList.toggle("picked", picked.has(book.dataset.book ?? ""));
      }
    },
    // A line across the lower middle, so one chapter is current at a time.
    { rootMargin: "-62% 0px -37% 0px" },
  );
  document
    .querySelectorAll(".chapter")
    .forEach((chapter) => observer.observe(chapter));
}

function showYears({ source, years, stack }: View): void {
  const nav = byId("years");
  nav.hidden = years.length < 2;
  nav.replaceChildren(
    ...years.slice(0, 8).map((year) => {
      const link = document.createElement("a");
      link.textContent = String(year);
      link.href = `?year=${year}`;
      if (year === stack.year) link.setAttribute("aria-current", "true");
      if (source === "export") {
        link.addEventListener("click", (event) => {
          event.preventDefault();
          showExport(year);
        });
      }
      return link;
    }),
  );
}

function notes({ stack, notes: extra }: View): string[] {
  const lines = [...extra];
  if (stack.inches) {
    lines.push(
      `Height assumes ${PAGES_PER_INCH} pages to the inch, about a trade paperback.`,
    );
  }
  if (stack.unmeasured) {
    lines.push(
      `${stack.unmeasured} ${stack.unmeasured === 1 ? "book has" : "books have"} no page count, so ${stack.unmeasured === 1 ? "it is" : "they are"} drawn thin and left out of the height.`,
    );
  }
  return lines;
}

function wireExport(): void {
  const input = byId<HTMLInputElement>("export");
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    if (file) void readExport(file);
    // Lets the same file be chosen again after a fix.
    input.value = "";
  });
  document.addEventListener("dragover", (event) => {
    event.preventDefault();
    document.body.classList.add("dropping");
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dropping");
  });
  document.addEventListener("drop", (event) => {
    event.preventDefault();
    document.body.classList.remove("dropping");
    const file = event.dataTransfer?.files[0];
    if (file) void readExport(file);
  });
}

/** Parsed here, in the browser. The file is never sent anywhere. */
async function readExport(file: File): Promise<void> {
  try {
    if (file.size > MAX_CSV_BYTES) throw new Error("That file is too large.");
    exported = parseGoodreadsCsv(await file.text());
  } catch (error) {
    say(error instanceof Error ? error.message : "Could not read that file.");
    return;
  }
  const years = stackYears(exported);
  if (!years.length) {
    say(
      "None of these books has a finish date. Goodreads only knows when you read a book if you set “Date read” on it.",
    );
    return;
  }
  say("");
  showExport(defaultStackYear(years));
}

function showExport(year: number): void {
  const undated = undatedCount(exported);
  show({
    source: "export",
    stack: buildStack(exported, year),
    years: stackYears(exported),
    notes: undated
      ? [
          `${undated.toLocaleString("en-US")} read ${undated === 1 ? "book has" : "books have"} no finish date, so ${undated === 1 ? "it is" : "they are"} not in any year.`,
        ]
      : [],
  });
  window.scrollTo({ top: 0 });
}

function wireSharing(widgetId: string | undefined): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-save]",
  )) {
    button.addEventListener("click", () => {
      button.disabled = true;
      save(button.dataset.save as StackFormat)
        .catch(() => say("Your browser could not draw the picture."))
        .finally(() => (button.disabled = false));
    });
  }
  const copy = byId<HTMLButtonElement>("copy");
  copy.hidden = !widgetId;
  copy.addEventListener("click", async () => {
    const url = `${location.origin}/stacked/${widgetId}?year=${current.stack.year}`;
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy link"), 1600);
    } catch {
      window.prompt("Copy this link", url);
    }
  });
}

async function save(format: StackFormat): Promise<void> {
  const { stack } = current;
  const { width, height } = FORMATS[format];
  const image = new Image();
  image.src = await imageUrl(stack, format);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.drawImage(image, 0, 0);
  // Safari can paint an SVG once before its embedded fonts are ready.
  await new Promise((resolve) => setTimeout(resolve, 80));
  context.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw new Error("No image");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${stack.year}-stacked-${format}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

async function imageUrl(stack: Stack, format: StackFormat): Promise<string> {
  const svg = renderStackImage(stack, format, {
    css: await embeddedFonts(),
    site: `${location.host}/stacked`,
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** An SVG drawn as an image cannot load the page's fonts, so carry them in. */
let fontCss: Promise<string> | undefined;
function embeddedFonts(): Promise<string> {
  fontCss ??= Promise.all([
    fontFace("IM Fell English", "400", "/fonts/im-fell-english-latin.woff2"),
    fontFace("Literata", "400 600", "/fonts/literata-latin.woff2"),
  ]).then((faces) => faces.join(""));
  return fontCss;
}

async function fontFace(
  family: string,
  weight: string,
  path: string,
): Promise<string> {
  const response = await fetch(path);
  if (!response.ok) return "";
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2")}`;
}

function readShared(): SharedData {
  const text = byId("stack-data").textContent?.trim();
  return text ? (JSON.parse(text) as SharedData) : {};
}

function say(message: string): void {
  const status = byId("status");
  status.textContent = message;
  // A file can be dropped anywhere, far from where the message shows.
  if (message) status.scrollIntoView({ block: "center" });
}

function element(tag: string, text: string, className = ""): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
