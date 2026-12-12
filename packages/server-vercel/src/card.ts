export const CARD_THEMES = ["editorial", "dark", "minimal"] as const;
export type CardTheme = (typeof CARD_THEMES)[number];

export interface CardBook {
  title: string;
  author: string;
  rating?: number;
}

export interface CardInput {
  title: string;
  books: CardBook[];
  theme?: CardTheme;
  message?: string;
}

interface Palette {
  background: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
}

const PALETTES: Record<CardTheme, Palette> = {
  editorial: {
    background: "#f7f4ee",
    surface: "#fffdfa",
    ink: "#171717",
    muted: "#68645d",
    accent: "#a23b33",
    border: "#d9d1c4",
  },
  dark: {
    background: "#171717",
    surface: "#221f1c",
    ink: "#f7f4ee",
    muted: "#b8b0a4",
    accent: "#e08a7f",
    border: "#3a352e",
  },
  minimal: {
    background: "#ffffff",
    surface: "#ffffff",
    ink: "#111111",
    muted: "#666666",
    accent: "#111111",
    border: "#e5e5e5",
  },
};

const SPINE_COLORS = [
  "#a23b33",
  "#3e765f",
  "#c9a77a",
  "#4a5a7a",
  "#7f2b27",
  "#5b6e4f",
];

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "ui-sans-serif, -apple-system, 'Segoe UI', sans-serif";

const CARD_WIDTH = 480;
const CARD_HEIGHT = 180;
const PADDING = 24;
const SPINE_WIDTH = 40;
const SPINE_HEIGHT = 88;
const SPINE_GAP = 8;
const MAX_SPINES = 4;

export function renderCardSvg(input: CardInput): string {
  const theme =
    input.theme && input.theme in PALETTES ? input.theme : "editorial";
  const palette = PALETTES[theme];
  const books = input.books.slice(0, MAX_SPINES);
  const label = escapeXml(input.title.toUpperCase()).slice(0, 48);

  const spines = books
    .map((book, index) => spine(book, index, palette))
    .join("");
  const textX = PADDING + MAX_SPINES * (SPINE_WIDTH + SPINE_GAP);
  const main = books[0];

  const body = main
    ? `
    <g transform="translate(${PADDING},52)">${spines}</g>
    <text x="${textX}" y="74" fill="${palette.ink}" font-family="${SERIF}" font-size="16" font-weight="700">${escapeXml(
      wrap(main.title, 26)[0] ?? "",
    )}</text>
    ${
      wrap(main.title, 26)[1]
        ? `<text x="${textX}" y="94" fill="${palette.ink}" font-family="${SERIF}" font-size="16" font-weight="700">${escapeXml(
            wrap(main.title, 26)[1]!,
          )}</text>`
        : ""
    }
    <text x="${textX}" y="114" fill="${palette.muted}" font-family="${SANS}" font-size="12">${escapeXml(
      truncate(main.author, 28),
    )}</text>
    ${ratingDots(main.rating, textX, 128, palette)}
    ${
      books.length > 1
        ? `<text x="${textX}" y="150" fill="${palette.muted}" font-family="${SANS}" font-size="10">${escapeXml(
            `+ ${books.length - 1} more on this shelf`,
          )}</text>`
        : ""
    }`
    : `
    <text x="${PADDING}" y="100" fill="${palette.muted}" font-family="${SERIF}" font-size="15">${escapeXml(
      truncate(input.message ?? "No books on this shelf yet.", 58),
    )}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" role="img" aria-label="${escapeXml(
    `${input.title}: ${books.map((book) => book.title).join(", ") || "no books"}`,
  )}">
  <rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${CARD_HEIGHT - 1}" rx="12" fill="${palette.background}" stroke="${palette.border}"/>
  <text x="${PADDING}" y="30" fill="${palette.muted}" font-family="${SANS}" font-size="10" letter-spacing="1.6">${label}</text>
  <text x="${CARD_WIDTH - PADDING}" y="30" text-anchor="end" fill="${palette.accent}" font-family="${SANS}" font-size="10" font-weight="700">goodreads-mcp</text>
  <line x1="${PADDING}" y1="40" x2="${CARD_WIDTH - PADDING}" y2="40" stroke="${palette.border}"/>${body}
</svg>`;
}

function spine(book: CardBook, index: number, palette: Palette): string {
  const color = SPINE_COLORS[hash(book.title) % SPINE_COLORS.length]!;
  const x = index * (SPINE_WIDTH + SPINE_GAP);
  const initial = escapeXml((book.title.trim()[0] ?? "?").toUpperCase());
  return `<g transform="translate(${x},0)">
    <rect width="${SPINE_WIDTH}" height="${SPINE_HEIGHT}" rx="3" fill="${color}"/>
    <rect x="4" y="4" width="${SPINE_WIDTH - 8}" height="${SPINE_HEIGHT - 8}" rx="2" fill="none" stroke="${palette.surface}" stroke-opacity="0.35"/>
    <rect x="${SPINE_WIDTH - 9}" y="4" width="2" height="${SPINE_HEIGHT - 8}" fill="${palette.surface}" fill-opacity="0.4"/>
    <text x="${SPINE_WIDTH / 2}" y="${SPINE_HEIGHT / 2 + 7}" text-anchor="middle" fill="${palette.surface}" font-family="${SERIF}" font-size="22" font-weight="700">${initial}</text>
  </g>`;
}

function ratingDots(
  rating: number | undefined,
  x: number,
  y: number,
  palette: Palette,
): string {
  if (!rating || rating <= 0) return "";
  const filled = Math.round(rating);
  return Array.from({ length: 5 }, (_, index) => {
    const color = index < filled ? palette.accent : palette.border;
    return `<circle cx="${x + index * 11 + 3}" cy="${y}" r="3" fill="${color}"/>`;
  }).join("");
}

function wrap(value: string, max: number): string[] {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line.length) line = word;
    else if (`${line} ${word}`.length <= max) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
    if (lines.length === 2) break;
  }
  if (line && lines.length < 2) lines.push(line);
  return lines.map((value) => truncate(value, max));
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function hash(value: string): number {
  let total = 0;
  for (const char of value) total = (total * 31 + char.codePointAt(0)!) >>> 0;
  return total;
}

function escapeXml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char]!,
  );
}
