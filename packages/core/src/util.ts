export function clean(value: string | undefined): string | undefined {
  const result = value?.trim();
  return result ? result : undefined;
}

export function parseNumber(value: string | undefined): number | undefined {
  const normalized = clean(value);
  if (!normalized) return undefined;
  const result = Number(normalized.replace(/,/g, ""));
  return Number.isFinite(result) ? result : undefined;
}

export function parseDate(value: string | undefined): string | undefined {
  const normalized = clean(value);
  if (!normalized || normalized.toLowerCase() === "not set") return undefined;
  const calendar = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(normalized);
  if (calendar) {
    const year = Number(calendar[1]);
    const month = Number(calendar[2]);
    const day = Number(calendar[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return undefined;
    }
    return date.toISOString();
  }
  const timestamp = Date.parse(normalized);
  return Number.isNaN(timestamp)
    ? undefined
    : new Date(timestamp).toISOString();
}

/** Goodreads writes 0 when the reader has not rated the book. */
export function userRating(value: number | undefined): number | undefined {
  if (value === undefined || value <= 0) return undefined;
  return value;
}

/**
 * Shelf names stored for tool calls. Goodreads CSV position suffixes and
 * spaces are normalized into the slug alphabet the shelf tools accept.
 */
export function normalizeShelfName(
  value: string | undefined,
): string | undefined {
  const stripped = value
    ?.trim()
    .replace(/\s*\(#\d+\)$/, "")
    .trim();
  if (!stripped) return undefined;
  const slug = stripped.replace(/\s+/g, "-").replace(/[^A-Za-z0-9_-]/g, "");
  return /^[A-Za-z0-9_-]{1,64}$/.test(slug) ? slug : undefined;
}

export function parseShelfList(value: string | undefined): string[] {
  const names = (value ?? "")
    .split(",")
    .map((part) => normalizeShelfName(part))
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

export function normalizeIsbn(value: string | undefined): string | undefined {
  const normalized = value?.replace(/[^0-9Xx]/g, "").toUpperCase();
  return normalized && (normalized.length === 10 || normalized.length === 13)
    ? normalized
    : undefined;
}

export function stableBookId(book: {
  goodreadsBookId?: string;
  isbn13?: string;
  isbn?: string;
  title: string;
  author: string;
}): string {
  if (book.goodreadsBookId) return `goodreads:${book.goodreadsBookId}`;
  if (book.isbn13) return `isbn:${book.isbn13}`;
  if (book.isbn) return `isbn:${book.isbn}`;
  return `book:${slug(`${book.title}-${book.author}`)}`;
}

export function slug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
