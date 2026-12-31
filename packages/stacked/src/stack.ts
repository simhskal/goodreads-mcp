/** The fields a stack needs. Core and stored books both satisfy this. */
export interface StackBook {
  id?: string;
  goodreadsId?: string;
  goodreadsBookId?: string;
  title: string;
  author: string;
  shelf?: string;
  exclusiveShelf?: string;
  dateRead?: string | null;
  pages?: number | null;
  rating?: number | null;
  averageRating?: number | null;
  yearPublished?: number | null;
  originalYearPublished?: number | null;
}

export interface StackedBook {
  title: string;
  author: string;
  /** Calendar date, YYYY-MM-DD. */
  finished: string;
  pages?: number;
  /** Absent when Goodreads has no page count. */
  inches?: number;
  rating?: number;
  averageRating?: number;
  published?: number;
}

export interface Stack {
  year: number;
  /** In the order they were finished: the first is the bottom of the pile. */
  books: StackedBook[];
  pages: number;
  inches: number;
  /** Books drawn but not measured, because they have no page count. */
  unmeasured: number;
}

/**
 * Pages per inch of a typical trade paperback. Real paper runs from roughly
 * 350 to 450, so a stack is an honest estimate and the page says so.
 */
export const PAGES_PER_INCH = 400;

/** Years with at least one finished book, newest first. */
export function stackYears(books: readonly StackBook[]): number[] {
  const years = new Set<number>();
  for (const book of books) {
    const date = finishedOn(book);
    if (date) years.add(yearOf(date));
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * The year a visitor most likely wants. People look back in January and
 * February, so the new year only takes over in March.
 */
export function defaultStackYear(
  years: readonly number[],
  now = new Date(),
): number {
  const current = now.getUTCFullYear();
  const wanted = now.getUTCMonth() < 2 ? current - 1 : current;
  if (years.includes(wanted)) return wanted;
  return years.find((year) => year <= current) ?? wanted;
}

export function buildStack(books: readonly StackBook[], year: number): Stack {
  const stacked = mergeDuplicates(books)
    .flatMap((book) => {
      const date = finishedOn(book);
      return date && yearOf(date) === year ? [toStacked(book, date)] : [];
    })
    .sort(
      (a, b) =>
        a.finished.localeCompare(b.finished) || a.title.localeCompare(b.title),
    );
  const pages = stacked.reduce((sum, book) => sum + (book.pages ?? 0), 0);
  return {
    year,
    books: stacked,
    pages,
    inches: pages / PAGES_PER_INCH,
    unmeasured: stacked.filter((book) => book.pages === undefined).length,
  };
}

/** Read books that cannot be placed in any year. */
export function undatedCount(books: readonly StackBook[]): number {
  return mergeDuplicates(books).filter(
    (book) => isRead(book) && !finishedOn(book),
  ).length;
}

function toStacked(book: StackBook, finished: string): StackedBook {
  const pages = positive(book.pages);
  const rating = positive(book.rating);
  const averageRating = positive(book.averageRating);
  const published = book.originalYearPublished ?? book.yearPublished;
  return {
    title: withoutSeries(book.title),
    author: book.author,
    finished,
    ...(pages ? { pages, inches: pages / PAGES_PER_INCH } : {}),
    ...(rating ? { rating } : {}),
    ...(averageRating ? { averageRating } : {}),
    // Zero and negative years are real: Goodreads dates Homer to -700.
    ...(typeof published === "number" ? { published } : {}),
  };
}

/** Goodreads titles read "Dune (Dune, #1)", which is noise in a sentence. */
function withoutSeries(title: string): string {
  return title.replace(/\s*\([^()]*#[^()]*\)\s*$/, "").trim() || title;
}

/**
 * An account with both a CSV import and a live feed stores a row per source,
 * and counting both would double the stack.
 */
function mergeDuplicates(books: readonly StackBook[]): StackBook[] {
  const merged = new Map<string, StackBook>();
  for (const book of books) {
    const key = identity(book);
    const seen = merged.get(key);
    merged.set(key, seen ? fillGaps(seen, book) : book);
  }
  return [...merged.values()];
}

function identity(book: StackBook): string {
  const goodreadsId = book.goodreadsId || book.goodreadsBookId;
  return goodreadsId
    ? `id:${goodreadsId}`
    : `book:${book.title}\0${book.author}`.toLowerCase();
}

function fillGaps(base: StackBook, extra: StackBook): StackBook {
  const known = Object.entries(base).filter(
    ([, value]) => value !== undefined && value !== null,
  );
  return { ...extra, ...Object.fromEntries(known) } as StackBook;
}

function isRead(book: StackBook): boolean {
  return (book.exclusiveShelf ?? book.shelf) === "read";
}

/** Goodreads keeps a finish date on abandoned and re-shelved books too. */
function finishedOn(book: StackBook): string | undefined {
  if (!isRead(book) || !book.dateRead) return undefined;
  const date = new Date(book.dateRead);
  return Number.isNaN(date.valueOf())
    ? undefined
    : date.toISOString().slice(0, 10);
}

function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

function positive(value: number | null | undefined): number | undefined {
  return typeof value === "number" && value > 0 ? value : undefined;
}
