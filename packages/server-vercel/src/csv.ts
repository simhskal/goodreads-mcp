import {
  parseGoodreadsCsv as parseCoreCsv,
  type Book,
} from "@organized-chaos/goodreads-mcp-core";
import type { StoredBook } from "./types.js";

export function parseGoodreadsCsv(input: string): StoredBook[] {
  return parseCoreCsv(input).map(fromCoreBook);
}

export function fromCoreBook(book: Book): StoredBook {
  return {
    goodreadsId: book.goodreadsBookId,
    title: book.title,
    author: book.author,
    isbn: book.isbn,
    isbn13: book.isbn13,
    shelf: book.shelf,
    shelves: book.shelves,
    rating: book.rating,
    averageRating: book.averageRating,
    dateRead: book.dateRead,
    dateAdded: book.dateAdded,
    review: book.review,
    coverUrl: book.coverUrl,
    goodreadsUrl: book.goodreadsUrl,
    pages: book.pages,
    yearPublished: book.yearPublished,
    source: book.source,
  };
}
