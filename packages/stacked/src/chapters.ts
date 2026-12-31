import type { Stack, StackedBook } from "./stack.js";

export interface Chapter {
  id: string;
  kicker: string;
  title: string;
  body: string;
  /** Indexes into `stack.books` to pull out of the pile. */
  books: number[];
}

/** Everyday heights in inches, shortest first. */
const LANDMARKS: ReadonlyArray<readonly [inches: number, name: string]> = [
  [4, "a soup can"],
  [12, "a wine bottle"],
  [15, "a bowling pin"],
  [18, "a dining chair seat"],
  [30, "a dining table"],
  [36, "a kitchen counter"],
  [42, "a bar counter"],
  [80, "a front door"],
  [120, "a basketball hoop"],
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const OLD_BOOK_YEARS = 50;
const CROWD_GAP = 1;

/**
 * The story of one stack. Each chapter states only what the numbers support,
 * and one without evidence is left out rather than padded.
 */
export function chapters(stack: Stack): Chapter[] {
  if (!stack.books.length) return [];
  return [
    bookends(stack),
    thickest(stack),
    busiestMonth(stack),
    againstTheCrowd(stack),
    oldest(stack),
    repeatAuthor(stack),
    ribbons(stack),
    shape(stack),
  ].filter((chapter): chapter is Chapter => chapter !== undefined);
}

export function formatInches(inches: number): string {
  return inches >= 10 ? String(Math.round(inches)) : inches.toFixed(1);
}

/** The tallest landmark the stack clears, if it clears one. */
export function landmark(inches: number): string | undefined {
  return LANDMARKS.filter(([height]) => inches > height).at(-1)?.[1];
}

export function summary(stack: Stack): string {
  const parts = [count(stack.books.length, "book")];
  if (stack.pages) parts.push(`${stack.pages.toLocaleString("en-US")} pages`);
  return parts.join(" · ");
}

function bookends(stack: Stack): Chapter | undefined {
  const first = stack.books[0]!;
  const last = stack.books.at(-1)!;
  if (stack.books.length < 2) return undefined;
  return {
    id: "bookends",
    kicker: "Bottom to top",
    title: `It starts with ${first.title}.`,
    body: `Finished ${day(first)}, so everything else sits on it. ${last.title} went on top ${day(last)}.`,
    books: [0, stack.books.length - 1],
  };
}

function thickest(stack: Stack): Chapter | undefined {
  const measured = indexed(stack).filter(({ book }) => book.pages);
  if (measured.length < 3) return undefined;
  const byPages = [...measured].sort((a, b) => b.book.pages! - a.book.pages!);
  const { book, index } = byPages[0]!;
  const thin = byPages.at(-1)!.book;
  if (book.pages === thin.pages) return undefined;
  const share = Math.round((book.pages! / stack.pages) * 100);
  return {
    id: "thickest",
    kicker: "The load-bearing book",
    title: `${book.title} is holding this up.`,
    body: `${book.pages!.toLocaleString("en-US")} pages, or ${share}% of the whole stack. The slimmest, ${thin.title}, is ${thin.pages!.toLocaleString("en-US")}.`,
    books: [index],
  };
}

function busiestMonth(stack: Stack): Chapter | undefined {
  const months = MONTHS.map((name, month) => ({
    name,
    books: indexed(stack).filter(
      ({ book }) => Number(book.finished.slice(5, 7)) === month + 1,
    ),
  })).sort((a, b) => b.books.length - a.books.length);
  const [top, second] = months;
  // A tie has no busiest month.
  if (!top || top.books.length < 2) return undefined;
  if (top.books.length === second!.books.length) return undefined;
  const lastMonth = Number(stack.books.at(-1)!.finished.slice(5, 7));
  const busy = months.filter(({ books }) => books.length).length;
  // Months after the last book may simply not have happened yet.
  const quiet = lastMonth - busy;
  const measured = top.books.every(({ book }) => book.pages);
  const pages = top.books.reduce((sum, { book }) => sum + (book.pages ?? 0), 0);
  return {
    id: "month",
    kicker: "The growth spurt",
    title: `${top.name} did the heavy lifting.`,
    body: `${count(top.books.length, "book")}${measured ? ` and ${pages.toLocaleString("en-US")} pages` : ""} in one month.${quiet ? ` ${count(quiet, "month")} added nothing. Life happens.` : ""}`,
    books: top.books.map(({ index }) => index),
  };
}

function againstTheCrowd(stack: Stack): Chapter | undefined {
  const [widest] = indexed(stack)
    .filter(({ book }) => book.rating && book.averageRating)
    .map((entry) => ({
      ...entry,
      gap: entry.book.rating! - entry.book.averageRating!,
    }))
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  if (!widest || Math.abs(widest.gap) < CROWD_GAP) return undefined;
  const { book, gap, index } = widest;
  return {
    id: "crowd",
    kicker: "Against the crowd",
    title:
      gap > 0 ? `${book.title} deserved better.` : `${book.title} didn’t land.`,
    body: `Rated ${book.rating} here. Goodreads gives it ${book.averageRating!.toFixed(2)}.`,
    books: [index],
  };
}

function oldest(stack: Stack): Chapter | undefined {
  const [first] = indexed(stack)
    .filter(({ book }) => book.published !== undefined)
    .sort((a, b) => a.book.published! - b.book.published!);
  if (!first) return undefined;
  const age = stack.year - first.book.published!;
  if (age < OLD_BOOK_YEARS) return undefined;
  const published = first.book.published!;
  return {
    id: "oldest",
    kicker: "The deepest layer",
    title: `${first.book.title} is ${age.toLocaleString("en-US")} years old.`,
    body: `${first.book.author}, ${published < 0 ? `${-published} BC` : published}. Still taking up shelf space.`,
    books: [first.index],
  };
}

function repeatAuthor(stack: Stack): Chapter | undefined {
  const top = topAuthor(stack);
  if (!top || top.books.length < 2) return undefined;
  return {
    id: "author",
    kicker: "Came back for more",
    title: `${top.author}, ${top.books.length === 2 ? "twice" : `${top.books.length} times`}.`,
    body: `${list(top.books.map(({ book }) => book.title))}.`,
    books: top.books.map(({ index }) => index),
  };
}

function ribbons(stack: Stack): Chapter | undefined {
  const loved = indexed(stack).filter(({ book }) => book.rating === 5);
  if (!loved.length) return undefined;
  return {
    id: "ribbons",
    kicker: "Worth a ribbon",
    title:
      loved.length === 1
        ? "One book got five stars."
        : `${loved.length} books got five stars.`,
    body: `${list(loved.map(({ book }) => book.title))}.`,
    books: loved.map(({ index }) => index),
  };
}

/** One name for the whole pile. The first rule that fits wins. */
function shape(stack: Stack): Chapter | undefined {
  const total = stack.books.length;
  if (total < 5) return undefined;
  const measured = total - stack.unmeasured;
  const average = measured ? Math.round(stack.pages / measured) : 0;
  const top = topAuthor(stack);
  const published = stack.books
    .flatMap((book) => (book.published === undefined ? [] : [book.published]))
    .sort((a, b) => a - b);
  const old = published.filter((year) => stack.year - year >= OLD_BOOK_YEARS);
  const months = new Set(stack.books.map((book) => book.finished.slice(0, 7)));

  const verdict = (title: string, body: string): Chapter => ({
    id: "shape",
    kicker: "What kind of stack is this?",
    title,
    body,
    books: [],
  });
  if (average >= 450) {
    return verdict(
      "The Doorstop.",
      `${average} pages a book on average. Lift with your knees.`,
    );
  }
  if (old.length >= 3 && old.length * 3 >= total) {
    return verdict(
      "The Dig Site.",
      `${old.length} of ${total} books are at least ${OLD_BOOK_YEARS} years old. Bring a brush.`,
    );
  }
  if (top && top.books.length >= 3 && top.books.length * 4 >= total) {
    return verdict(
      "The Shrine.",
      `${top.books.length} of ${total} books are by ${top.author}. No notes.`,
    );
  }
  if (measured && average <= 230) {
    return verdict(
      "The Deck of Cards.",
      `${average} pages a book on average. Short, sharp, next.`,
    );
  }
  if (months.size >= 10) {
    return verdict(
      "The Drystone Wall.",
      `Books finished in ${months.size} different months. Built slowly, stands up.`,
    );
  }
  return verdict(
    "The Snowdrift.",
    `${count(total, "book")} in ${count(months.size, "month")}, and still in between. It came in bursts.`,
  );
}

function topAuthor(stack: Stack) {
  const byAuthor = new Map<string, ReturnType<typeof indexed>>();
  for (const entry of indexed(stack)) {
    const books = byAuthor.get(entry.book.author) ?? [];
    byAuthor.set(entry.book.author, [...books, entry]);
  }
  return [...byAuthor]
    .map(([author, books]) => ({ author, books }))
    .sort(
      (a, b) =>
        b.books.length - a.books.length || a.author.localeCompare(b.author),
    )[0];
}

function indexed(stack: Stack): Array<{ book: StackedBook; index: number }> {
  return stack.books.map((book, index) => ({ book, index }));
}

function day(book: StackedBook): string {
  const [, month, date] = book.finished.split("-").map(Number);
  return `${MONTHS[month! - 1]} ${date}`;
}

function count(value: number, noun: string): string {
  return `${value.toLocaleString("en-US")} ${noun}${value === 1 ? "" : "s"}`;
}

function list(titles: string[], max = 4): string {
  if (titles.length > max) {
    return `${titles.slice(0, max).join(", ")}, and ${titles.length - max} more`;
  }
  if (titles.length < 2) return titles.join("");
  return `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)}`;
}
