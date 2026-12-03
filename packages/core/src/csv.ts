import type { Book } from "./types.js";
import {
  clean,
  normalizeIsbn,
  normalizeShelfName,
  parseDate,
  parseNumber,
  parseShelfList,
  stableBookId,
  userRating,
} from "./util.js";

export const MAX_CSV_BYTES = 10_000_000;
export const MAX_CSV_DATA_ROWS = 50_000;
export const MAX_CSV_FIELD_LENGTH = 100_000;
export const MAX_CSV_COLUMNS = 64;

/**
 * Goodreads writes ISBN cells as spreadsheet formulas (`="978..."` or `=""`)
 * so Excel keeps them as text. Quoted CSV exports can also arrive as
 * `="978..."`.
 */
export function unwrapSpreadsheetText(
  value: string | undefined,
): string | undefined {
  const trimmed = clean(value);
  if (!trimmed) return undefined;
  const formula = /^="([\s\S]*)"$/.exec(trimmed);
  return formula ? clean(formula[1]) : trimmed;
}

function reviewText(value: string | undefined): string | undefined {
  const cleaned = clean(value);
  if (!cleaned) return undefined;
  return clean(
    cleaned
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'"),
  );
}

function rows(input: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const append = (char: string) => {
    if (field.length >= MAX_CSV_FIELD_LENGTH) {
      throw new Error("A CSV field exceeds the length limit.");
    }
    field += char;
  };
  const finishField = () => {
    if (row.length >= MAX_CSV_COLUMNS) {
      throw new Error("A CSV row has too many columns.");
    }
    row.push(field);
    field = "";
  };
  const finishRow = () => {
    finishField();
    const completed = row;
    row = [];
    if (completed.every((value) => value === "")) return;
    if (result.length > MAX_CSV_DATA_ROWS) {
      throw new Error("CSV exports are limited to 50000 books.");
    }
    result.push(completed);
  };

  for (let index = 0; index < input.length; index++) {
    const char = input[index]!;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        append('"');
        index++;
      } else if (char === '"') quoted = false;
      else append(char);
    } else if (char === '"') quoted = true;
    else if (char === ",") finishField();
    else if (char === "\n") {
      if (field.endsWith("\r")) field = field.slice(0, -1);
      finishRow();
    } else append(char);
  }
  if (quoted) throw new Error("Invalid CSV: unterminated quoted field");
  if (field || row.length) {
    if (field.endsWith("\r")) field = field.slice(0, -1);
    finishRow();
  }
  return result;
}

export function parseGoodreadsCsv(input: string): Book[] {
  const parsed = rows(input.replace(/^\uFEFF/, ""));
  const headers = parsed.shift()?.map((header) => header.trim());
  if (!headers?.includes("Title") || !headers.includes("Author")) {
    throw new Error("Invalid Goodreads CSV: expected Title and Author columns");
  }
  return parsed
    .filter((row) => row.some(Boolean))
    .map((row): Book => {
      const record = Object.fromEntries(
        headers.map((header, index) => [header, row[index] ?? ""]),
      );
      const title = clean(record["Title"]) ?? "Untitled";
      const author = clean(record["Author"]) ?? "Unknown author";
      const isbn = normalizeIsbn(unwrapSpreadsheetText(record["ISBN"]));
      const isbn13 = normalizeIsbn(unwrapSpreadsheetText(record["ISBN13"]));
      const goodreadsBookId = clean(record["Book Id"]);
      const shelfNames = parseShelfList(record["Bookshelves"]);
      const exclusiveShelf = normalizeShelfName(record["Exclusive Shelf"]);
      const shelf = exclusiveShelf ?? shelfNames[0] ?? "read";
      const book: Book = { id: "", title, author, shelf, source: "csv" };
      const optional: Record<string, unknown> = {
        additionalAuthors: clean(record["Additional Authors"])
          ?.split(",")
          .map((v) => v.trim())
          .filter(Boolean),
        shelves: [...new Set([shelf, ...shelfNames])],
        isbn,
        isbn13,
        goodreadsBookId,
        exclusiveShelf,
        rating: userRating(parseNumber(record["My Rating"])),
        averageRating: parseNumber(record["Average Rating"]),
        publisher: clean(record["Publisher"]),
        binding: clean(record["Binding"]),
        pages: parseNumber(record["Number of Pages"]),
        yearPublished: parseNumber(
          record["Year Published"] || record["Original Publication Year"],
        ),
        dateRead: parseDate(record["Date Read"]),
        dateAdded: parseDate(record["Date Added"]),
        review: reviewText(record["My Review"]),
        readCount: parseNumber(record["Read Count"]),
        ownedCopies: parseNumber(record["Owned Copies"]),
      };
      for (const [key, value] of Object.entries(optional)) {
        if (value !== undefined)
          (book as unknown as Record<string, unknown>)[key] = value;
      }
      book.id = stableBookId(book);
      return book;
    });
}
