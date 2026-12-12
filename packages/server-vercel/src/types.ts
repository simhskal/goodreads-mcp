export interface StoredBook {
  goodreadsId?: string;
  title: string;
  author: string;
  isbn?: string;
  isbn13?: string;
  shelf: string;
  shelves?: string[];
  rating?: number;
  averageRating?: number;
  dateRead?: string;
  dateAdded?: string;
  review?: string;
  coverUrl?: string;
  goodreadsUrl?: string;
  pages?: number;
  yearPublished?: number;
  source: "csv" | "rss";
}

export interface GoodreadsProfile {
  authUserId: string;
  goodreadsUserId: string;
  profileUrl: string;
  encryptedRssKey: string | null;
}

export interface WidgetConfig {
  widgetId: string;
  authUserId: string;
  enabled: boolean;
  allowedShelves: string[];
  showRatings: boolean;
  showReviews: boolean;
  showStats: boolean;
  defaultTheme: string;
  defaultLayout: string;
  createdAt: string;
  updatedAt: string;
}

export interface WidgetUpdate {
  enabled?: boolean;
  allowedShelves?: string[];
  showRatings?: boolean;
  showReviews?: boolean;
  showStats?: boolean;
  defaultTheme?: string;
  defaultLayout?: string;
}
