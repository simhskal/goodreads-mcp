export const LAYOUTS = ["shelf", "currently-reading", "grid", "strip"] as const;
export type BookshelfLayout = (typeof LAYOUTS)[number];

export const THEMES = ["editorial", "dark", "minimal", "spines"] as const;
export type BookshelfTheme = (typeof THEMES)[number];

export interface BookshelfBook {
  title: string;
  author: string;
  isbn?: string;
  isbn13?: string;
  coverUrl?: string;
  goodreadsUrl?: string;
  rating?: number;
  averageRating?: number;
  dateRead?: string;
  pages?: number;
  yearPublished?: number;
}

export interface BookshelfStats {
  booksRead: number;
  pagesRead: number;
  ratedBooks: number;
  averageRating?: number;
  authors: number;
  topAuthors: Array<{ author: string; count: number }>;
}

export interface BookshelfPayload {
  widgetId?: string;
  shelf: string;
  theme?: BookshelfTheme;
  layout?: BookshelfLayout;
  books: BookshelfBook[];
  stats?: BookshelfStats;
  generatedAt?: string;
}

export interface FetchBookshelfOptions {
  user?: string;
  widget?: string;
  demo?: string;
  shelf?: string;
  limit?: number;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
}
