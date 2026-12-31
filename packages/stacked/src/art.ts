import { formatInches, landmark, summary } from "./chapters.js";
import type { Stack, StackedBook } from "./stack.js";

/** Flat paper colours from the site's tunnel-book illustration. */
const PAPER = {
  night: "#22305A",
  ground: "#18213D",
  hill: "#2C6468",
  tree: "#1C474C",
  moon: "#F3EDDF",
  crater: "#E4DBC5",
  cream: "#F3EDDF",
  oak: "#E0A93F",
  ink: "#1F2537",
  red: "#A2432F",
  haze: "#C9CFDD",
} as const;

const COVERS = [
  { cloth: "#A2432F", ink: "#F3EDDF", trim: "#E0A93F" },
  { cloth: "#2C6468", ink: "#F3EDDF", trim: "#E0A93F" },
  { cloth: "#E0A93F", ink: "#1F2537", trim: "#A2432F" },
  { cloth: "#4A5890", ink: "#F3EDDF", trim: "#E0A93F" },
  { cloth: "#F3EDDF", ink: "#1F2537", trim: "#A2432F" },
  { cloth: "#8FA79A", ink: "#1F2537", trim: "#F3EDDF" },
] as const;

const DISPLAY = "'IM Fell English','IM FELL English',Georgia,serif";
const SERIF = "Literata,Georgia,serif";

const READER_HEIGHT = 86;
/** A book with no page count is drawn as a pamphlet and left unmeasured. */
const UNMEASURED_INCHES = 0.15;
const MIN_THICKNESS = 2.5;
const MIN_LABEL_THICKNESS = 13;
/** Past this many books the cut-paper edge is too fine to see and too slow. */
const MAX_CUT_BOOKS = 60;

export const FORMATS = {
  /** Link previews. */
  og: { width: 1200, height: 630 },
  /** Instagram feed. */
  post: { width: 1080, height: 1350 },
  /** Instagram and TikTok stories. */
  story: { width: 1080, height: 1920 },
} as const;
export type StackFormat = keyof typeof FORMATS;

export function isStackFormat(value: string): value is StackFormat {
  return Object.hasOwn(FORMATS, value);
}

interface Pile {
  /** Horizontal centre of the pile. */
  x: number;
  /** Where the bottom book rests. */
  floor: number;
  /** Vertical room for the books and the reader on top. */
  height: number;
  width: number;
}

export interface ImageOptions {
  /** Extra CSS, such as embedded fonts for a browser canvas. */
  css?: string;
  /** Shown small at the foot, so a screenshot still leads somewhere. */
  site?: string;
}

/** The pile alone on a clear ground, for the page to animate. */
export function renderPile(stack: Stack): string {
  const width = 640;
  const height = 900;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(describe(stack))}">
${defs()}${pile(stack, { x: 292, floor: height - 24, height: height - 40, width: 470 })}
</svg>`;
}

/** A finished picture to share. */
export function renderStackImage(
  stack: Stack,
  format: StackFormat,
  options: ImageOptions = {},
): string {
  const { width, height } = FORMATS[format];
  const scene =
    format === "og" ? wide(stack, options) : tall(stack, format, options);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(describe(stack))}">
${options.css ? `<style>${options.css}</style>` : ""}${defs()}
<rect width="${width}" height="${height}" fill="${PAPER.night}"/>${scene}
</svg>`;
}

export function describe(stack: Stack): string {
  const height = stack.inches
    ? `, ${formatInches(stack.inches)} inches tall`
    : "";
  return `${stack.year}, stacked: ${summary(stack)}${height}`;
}

function wide(stack: Stack, options: ImageOptions): string {
  const floor = 566;
  return `${sky(1200, 528, 96, 54)}${hills(1200, 630, floor)}
${pile(stack, { x: 830, floor, height: 536, width: 420 })}
${text(72, 172, 104, `${stack.year},`)}${text(72, 274, 104, "stacked.")}
${measure(stack, 72, 372, 46)}
${small(72, 418, 25, summary(stack), PAPER.haze)}
${options.site ? small(72, 600, 20, options.site, PAPER.cream) : ""}`;
}

function tall(
  stack: Stack,
  format: "post" | "story",
  options: ImageOptions,
): string {
  const { height } = FORMATS[format];
  // Apps cover the top and bottom of a story with their own controls.
  const inset = format === "story" ? 170 : 0;
  const top = 164 + inset;
  const floor = height - inset - 240;
  const foot = floor + 124;
  return `${sky(1080, 912, top - 14, 84)}${hills(1080, height, floor)}
${text(72, top, 124, `${stack.year},`)}${text(72, top + 116, 124, "stacked.")}
${pile(stack, { x: 505, floor, height: floor - top - 146, width: 640 })}
${measure(stack, 72, foot, 58)}
${small(72, foot + 52, 28, summary(stack), PAPER.haze)}
${options.site ? small(1008, foot + 52, 24, options.site, PAPER.cream, "end") : ""}`;
}

function measure(stack: Stack, x: number, y: number, size: number): string {
  if (!stack.inches) return "";
  const beaten = landmark(stack.inches);
  const line = `${formatInches(stack.inches)} inches tall`;
  return `${text(x, y, size, line, PAPER.oak)}${
    beaten
      ? small(
          x,
          y - size - 4,
          Math.round(size * 0.48),
          `Taller than ${beaten}`,
          PAPER.cream,
        )
      : ""
  }`;
}

function pile(stack: Stack, box: Pile): string {
  const room = box.height - READER_HEIGHT * 1.15;
  const drawn = stack.books.reduce(
    (sum, book) => sum + (book.inches ?? UNMEASURED_INCHES),
    0,
  );
  // A short stack should look short, so a book never grows past life-ish size.
  const scale = Math.min(room / Math.max(drawn, 0.1), 62);
  let top = box.floor;
  const covers = pickCovers(stack);
  const books = stack.books.map((book, index) => {
    const thickness = Math.max(
      (book.inches ?? UNMEASURED_INCHES) * scale,
      MIN_THICKNESS,
    );
    top -= thickness;
    return spine(
      book,
      index,
      covers[index]!,
      { ...box, top, thickness },
      stack.books.length,
    );
  });
  return `${tape(stack, box, scale)}<g class="pile">${books.join("")}
<g class="reader" style="--i:${stack.books.length}"><g transform="translate(${box.x - 20} ${round(top)}) scale(1.12)">${READER}</g></g></g>`;
}

type Cover = (typeof COVERS)[number];

/** A book keeps its colour from its title unless a neighbour already has it. */
function pickCovers(stack: Stack): Cover[] {
  const covers: Cover[] = [];
  for (const book of stack.books) {
    const near = covers.slice(-2);
    const free = COVERS.filter((cover) => !near.includes(cover));
    covers.push(free[seedOf(book) % free.length]!);
  }
  return covers;
}

function seedOf(book: StackedBook): number {
  return hash(`${book.title}\0${book.author}`);
}

function spine(
  book: StackedBook,
  index: number,
  cover: Cover,
  at: Pile & { top: number; thickness: number },
  total: number,
): string {
  const seed = seedOf(book);
  const width = Math.round(at.width * (0.82 + ((seed >>> 3) % 18) / 100));
  const jitter = ((seed >>> 8) % 31) - 15;
  const left = Math.round(at.x - width / 2 + jitter);
  const height = round(at.thickness);
  const tilt = round(
    ((((seed >>> 13) % 5) - 2) / 2) * Math.min(0.7, at.thickness / 60),
  );
  const cut = total <= MAX_CUT_BOOKS ? ' filter="url(#cut)"' : "";
  const bands =
    at.thickness >= 8
      ? [14, 20, width - 22, width - 16]
          .map(
            (x) =>
              `<rect x="${left + x}" y="${round(at.top + 1.5)}" width="2" height="${round(at.thickness - 3)}" fill="${cover.trim}"/>`,
          )
          .join("")
      : "";
  // The gap between covers is what makes a pile read as separate books.
  const edge = `<rect x="${left}" y="${round(at.top + at.thickness - 1)}" width="${width}" height="1" fill="${PAPER.ink}" fill-opacity=".45"/>`;
  return `<g class="book" data-book="${index}" style="--i:${index}"><title>${escapeXml(`${book.title} by ${book.author}`)}</title><g transform="rotate(${tilt} ${at.x} ${round(at.top + at.thickness / 2)})"><g${cut}><rect x="${left}" y="${round(at.top)}" width="${width}" height="${height}" rx="${Math.min(2.5, at.thickness / 4)}" fill="${cover.cloth}"/>${bands}${edge}${book.rating === 5 ? ribbon(left + width - 58, at.top, at.thickness, cover.cloth) : ""}</g>${label(book, left, width, at, cover.ink)}</g></g>`;
}

/** Five stars earns a ribbon hanging out of the pages. */
function ribbon(
  x: number,
  top: number,
  thickness: number,
  cloth: string,
): string {
  const length = Math.max(thickness * 0.72, 7);
  const width = Math.min(13, Math.max(6, thickness * 0.4));
  const fill =
    cloth === PAPER.oak || cloth === PAPER.cream ? PAPER.red : PAPER.oak;
  const y = round(top);
  const end = round(top + length);
  return `<path d="M${x} ${y}H${round(x + width)}V${end}L${round(x + width / 2)} ${round(end - width * 0.45)}L${x} ${end}Z" fill="${fill}"/>`;
}

function label(
  book: StackedBook,
  left: number,
  width: number,
  at: { top: number; thickness: number },
  ink: string,
): string {
  if (at.thickness < MIN_LABEL_THICKNESS) return "";
  const start = left + 38;
  const room = width - 38 - 76;
  const natural = Math.min(24, Math.round(at.thickness * 0.58));
  // Shrink a long title a little before cutting it.
  const size = Math.max(
    Math.min(natural, Math.floor(room / textWidth(book.title, 1))),
    Math.ceil(natural * 0.72),
  );
  const baseline = round(at.top + at.thickness / 2 + size * 0.34);
  const title = fit(book.title, size, room);
  const authorSize = Math.round(size * 0.72);
  const spare = room - textWidth(title, size) - 24;
  const surname = book.author.trim().split(/\s+/).at(-1) ?? "";
  const author =
    size >= 14 && textWidth(surname, authorSize) <= spare
      ? `<text x="${left + width - 74}" y="${baseline}" text-anchor="end" font-family="${SERIF}" font-size="${authorSize}" fill="${ink}" fill-opacity=".78">${escapeXml(surname)}</text>`
      : "";
  return `<text x="${start}" y="${baseline}" font-family="${SERIF}" font-weight="600" font-size="${size}" fill="${ink}">${escapeXml(title)}</text>${author}`;
}

/** A tailor's tape beside the pile, with the height at the top. */
function tape(stack: Stack, box: Pile, scale: number): string {
  if (!stack.inches) return "";
  const height = stack.inches * scale;
  const x = Math.round(box.x + box.width / 2 + 34);
  const top = round(box.floor - height);
  const step =
    [1, 2, 5, 10, 20, 50].find((inches) => inches * scale >= 11) ?? 100;
  const ticks: string[] = [];
  for (let inch = step; inch < stack.inches; inch += step) {
    const long = (inch / step) % 5 === 0;
    const y = round(box.floor - inch * scale);
    ticks.push(`<path d="M${x} ${y}h${long ? 18 : 10}"/>`);
    if (long && height - inch * scale > 16) {
      ticks.push(
        `<text x="${x + 34}" y="${round(y + 5)}" font-family="${SERIF}" font-size="14" fill="${PAPER.haze}" stroke="none">${inch}</text>`,
      );
    }
  }
  return `<g class="tape"><rect x="${x}" y="${top}" width="26" height="${round(height)}" fill="${PAPER.oak}"/><g stroke="${PAPER.ink}" stroke-width="1.5">${ticks.join("")}</g><text x="${x + 34}" y="${round(top + 8)}" font-family="${SERIF}" font-weight="600" font-size="19" fill="${PAPER.cream}">${formatInches(stack.inches)} in</text></g>`;
}

function defs(): string {
  return `<defs><filter id="cut" x="-3%" y="-12%" width="106%" height="124%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="11" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G"/></filter></defs>`;
}

function sky(width: number, x: number, y: number, r: number): string {
  const stars = [
    [0.09, 0.4],
    [0.37, 0.2],
    [0.52, 0.9],
    [0.62, 0.3],
    [0.95, 2.1],
  ]
    .map(
      ([sx, sy]) =>
        `<circle cx="${Math.round(width * sx!)}" cy="${Math.round(y * sy!)}" r="2.4"/>`,
    )
    .join("");
  return `<g fill="${PAPER.cream}" fill-opacity=".7">${stars}</g><g filter="url(#cut)"><circle cx="${x}" cy="${y}" r="${r}" fill="${PAPER.moon}"/><g fill="${PAPER.crater}"><ellipse cx="${x + r * 0.3}" cy="${y + r * 0.35}" rx="${r * 0.24}" ry="${r * 0.15}"/><circle cx="${x - r * 0.35}" cy="${y - r * 0.2}" r="${r * 0.13}"/></g></g>`;
}

function hills(width: number, height: number, floor: number): string {
  const tree = (x: number, size: number) =>
    `<path d="M${x} ${floor - size}C${x + size * 0.2} ${floor - size * 0.6} ${x + size * 0.18} ${floor - size * 0.1} ${x} ${floor}C${x - size * 0.18} ${floor - size * 0.1} ${x - size * 0.2} ${floor - size * 0.6} ${x} ${floor - size}Z" fill="${PAPER.tree}"/>`;
  return `<g filter="url(#cut)"><path d="M-20 ${floor - 22}C${width * 0.2} ${floor - 74} ${width * 0.38} ${floor - 60} ${width * 0.55} ${floor - 28}S${width * 0.86} ${floor - 86} ${width + 20} ${floor - 58}V${height + 20}H-20Z" fill="${PAPER.hill}"/>${tree(width * 0.045, 128)}${tree(width * 0.085, 88)}${tree(width * 0.965, 142)}<path d="M-20 ${floor - 4}C${width * 0.3} ${floor - 14} ${width * 0.7} ${floor + 4} ${width + 20} ${floor - 8}V${height + 20}H-20Z" fill="${PAPER.ground}"/></g>`;
}

function text(
  x: number,
  y: number,
  size: number,
  value: string,
  fill: string = PAPER.cream,
): string {
  return `<text x="${x}" y="${y}" font-family="${DISPLAY}" font-size="${size}" fill="${fill}">${escapeXml(value)}</text>`;
}

function small(
  x: number,
  y: number,
  size: number,
  value: string,
  fill: string,
  anchor = "start",
): string {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${SERIF}" font-weight="600" font-size="${size}" fill="${fill}">${escapeXml(value)}</text>`;
}

function fit(value: string, size: number, room: number): string {
  if (textWidth(value, size) <= room) return value;
  const short = value.split(/:\s/)[0]!;
  if (textWidth(short, size) <= room) return short;
  const letters = [...short];
  while (letters.length && textWidth(`${letters.join("")}…`, size) > room) {
    letters.pop();
  }
  return `${letters.join("").trimEnd()}…`;
}

/** An estimate that errs wide, since there is no font to measure on a server. */
function textWidth(value: string, size: number): number {
  let ems = 0;
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code >= 0x2e80) ems += 1;
    else if (/[iljtfr.,:;'’!| ]/.test(char)) ems += 0.36;
    else if (/[mwMWA-Z]/.test(char)) ems += 0.76;
    else ems += 0.58;
  }
  return ems * size;
}

function hash(value: string): number {
  let total = 0;
  for (const char of value) total = (total * 31 + char.codePointAt(0)!) >>> 0;
  return total;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function escapeXml(value: string): string {
  return (
    value
      // Control characters make an SVG unparseable, even when escaped.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(
        /[&<>"']/g,
        (char) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[char]!,
      )
  );
}

/** The reader from public/art/tunnel-near.svg, seated at the origin. */
const READER = `<path d="M-34 1C-36 -11 -12 -16 4 -12C22 -16 42 -11 40 1Z" fill="#3E4A7C"/><path d="M-14 -9C-23 -26 -19 -50 -5 -58C7 -63 18 -55 21 -42C23 -29 19 -16 15 -9Z" fill="#E0A93F"/><path d="M2 -56C6 -44 6 -26 2 -10" stroke="#C48C2C" stroke-width="1.6" fill="none"/><circle cx="7" cy="-70" r="11.5" fill="#E8C9A4"/><path d="M-5 -68C-7 -81 3 -86 12 -84C18 -83 20 -78 19 -75C11 -78 3 -76 -1 -64Z" fill="#1F2537"/><circle cx="-6" cy="-80" r="6" fill="#1F2537"/><path d="M12 -50C22 -46 29 -40 32 -33L26 -29C21 -35 15 -40 8 -42Z" fill="#C48C2C"/><circle cx="29" cy="-33" r="3.6" fill="#E8C9A4"/><path d="M-6 -59C-14 -61 -28 -55 -46 -63C-41 -51 -24 -46 -4 -52Z" fill="#A2432F"/><path d="M29 -48L45 -57L47 -33L31 -29Z" fill="#F3EDDF" stroke="#A2432F" stroke-width="2.2" stroke-linejoin="round"/>`;
