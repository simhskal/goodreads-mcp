import type { StackBook } from "../../stacked/src/stack.js";
import { randomBytes } from "node:crypto";
import type { QueryResultRow } from "pg";
import type {
  GoodreadsProfile,
  StoredBook,
  WidgetConfig,
  WidgetUpdate,
} from "./types.js";

export interface Database {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[] }>;
  transaction?<T>(fn: (db: Database) => Promise<T>): Promise<T>;
}

const BOOK_COLUMNS = 18;

const BOOK_UPDATE_COLUMNS = [
  "title",
  "author",
  "isbn",
  "isbn13",
  "rating",
  "average_rating",
  "date_read",
  "date_added",
  "review",
  "cover_url",
  "goodreads_url",
  "pages",
  "year_published",
  "shelves",
];

const WIDGET_FIELDS = `widget_id AS "widgetId",
  auth_user_id AS "authUserId",
  enabled,
  allowed_shelves AS "allowedShelves",
  show_ratings AS "showRatings",
  show_reviews AS "showReviews",
  show_stats AS "showStats",
  default_theme AS "defaultTheme",
  default_layout AS "defaultLayout",
  created_at AS "createdAt",
  updated_at AS "updatedAt"`;

const WIDGET_FIELDS_JOINED = `w.widget_id AS "widgetId",
  w.auth_user_id AS "authUserId",
  w.enabled,
  w.allowed_shelves AS "allowedShelves",
  w.show_ratings AS "showRatings",
  w.show_reviews AS "showReviews",
  w.show_stats AS "showStats",
  w.default_theme AS "defaultTheme",
  w.default_layout AS "defaultLayout",
  w.created_at AS "createdAt",
  w.updated_at AS "updatedAt"`;

const WIDGET_SELECT = `SELECT ${WIDGET_FIELDS} FROM widget_configs`;

const WIDGET_UPDATE_COLUMNS: Record<
  keyof WidgetUpdate,
  { column: string; array?: boolean }
> = {
  enabled: { column: "enabled" },
  allowedShelves: { column: "allowed_shelves", array: true },
  showRatings: { column: "show_ratings" },
  showReviews: { column: "show_reviews" },
  showStats: { column: "show_stats" },
  defaultTheme: { column: "default_theme" },
  defaultLayout: { column: "default_layout" },
};

/**
 * A widget id is a bearer capability: anyone who has it can read the shelves
 * it exposes. Keep it random and opaque, with no account or credential data.
 */
export function newWidgetId(): string {
  return `w_${randomBytes(18).toString("base64url")}`;
}
const BOOK_IMPORT_BATCH = 100;
const MAX_IMPORT_BOOKS = 50_000;

export function goodreadsBookInsertSql(rowCount: number): string {
  if (
    !Number.isInteger(rowCount) ||
    rowCount < 1 ||
    rowCount > BOOK_IMPORT_BATCH
  ) {
    throw new Error("Book import batch must contain between 1 and 100 rows.");
  }
  const tuples = Array.from({ length: rowCount }, (_, row) => {
    const values = Array.from({ length: BOOK_COLUMNS }, (_, column) => {
      const placeholder = `$${row * BOOK_COLUMNS + column + 1}`;
      return column === BOOK_COLUMNS - 1
        ? `${placeholder}::text[]`
        : placeholder;
    });
    return `(${values.join(",")})`;
  });
  return `INSERT INTO goodreads_books
      (auth_user_id, goodreads_id, title, author, isbn, isbn13, shelf,
       rating, average_rating, date_read, date_added, review, source,
       cover_url, goodreads_url, pages, year_published, shelves)
     VALUES ${tuples.join(",")}
     ON CONFLICT (auth_user_id, goodreads_id, shelf, source) DO UPDATE SET
       ${BOOK_UPDATE_COLUMNS.map((name) => `${name} = EXCLUDED.${name}`).join(", ")}
     WHERE (${BOOK_UPDATE_COLUMNS.map((name) => `goodreads_books.${name}`).join(", ")})
       IS DISTINCT FROM (${BOOK_UPDATE_COLUMNS.map((name) => `EXCLUDED.${name}`).join(", ")})`;
}

/** Matches the most books one widget request can return. */
const PUBLIC_BOOK_LIMIT = 100;
const DATE_READ = "NULLIF(date_read, '')::date";

export class LibraryRepository {
  constructor(private readonly db: Database) {}

  async saveProfile(
    authUserId: string,
    goodreadsUserId: string,
    profileUrl: string,
    encryptedRssKey?: string,
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO goodreads_profiles
        (auth_user_id, goodreads_user_id, profile_url, encrypted_rss_key)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (auth_user_id) DO UPDATE SET
         goodreads_user_id = EXCLUDED.goodreads_user_id,
         profile_url = EXCLUDED.profile_url,
         encrypted_rss_key = EXCLUDED.encrypted_rss_key,
         updated_at = NOW()`,
      [authUserId, goodreadsUserId, profileUrl, encryptedRssKey ?? null],
    );
  }

  async profile(authUserId: string): Promise<GoodreadsProfile | null> {
    const result = await this.db.query<GoodreadsProfile>(
      `SELECT auth_user_id AS "authUserId",
        goodreads_user_id AS "goodreadsUserId",
        profile_url AS "profileUrl",
        encrypted_rss_key AS "encryptedRssKey"
       FROM goodreads_profiles WHERE auth_user_id = $1`,
      [authUserId],
    );
    return result.rows[0] ?? null;
  }

  async importBooks(authUserId: string, books: StoredBook[]): Promise<number> {
    if (books.length > MAX_IMPORT_BOOKS) {
      throw new Error("Too many books to import.");
    }
    const unique = dedupeBooks(books);
    for (let offset = 0; offset < unique.length; offset += BOOK_IMPORT_BATCH) {
      const batch = unique.slice(offset, offset + BOOK_IMPORT_BATCH);
      await this.db.query(
        goodreadsBookInsertSql(batch.length),
        batch.flatMap((book) => bookValues(authUserId, book)),
      );
    }
    return books.length;
  }

  async shelves(authUserId: string): Promise<string[]> {
    const result = await this.db.query<{ shelf: string }>(
      `SELECT name AS shelf FROM (
         SELECT shelf AS name FROM goodreads_books WHERE auth_user_id = $1
         UNION
         SELECT unnest(shelves) AS name FROM goodreads_books WHERE auth_user_id = $1
       ) AS shelf_names
       WHERE name <> ''
       ORDER BY name`,
      [authUserId],
    );
    return result.rows.map(({ shelf }) => shelf);
  }

  async list(
    authUserId: string,
    shelf: string,
    limit: number,
    includeReviews = false,
  ) {
    const result = await this.db.query(
      `SELECT title, author, isbn, isbn13, shelf, rating,
        average_rating AS "averageRating", date_read AS "dateRead",
        date_added AS "dateAdded", ${includeReviews ? "review, " : ""}cover_url AS "coverUrl",
        goodreads_url AS "goodreadsUrl", pages,
        year_published AS "yearPublished"
       FROM goodreads_books WHERE auth_user_id = $1 AND (shelf = $2 OR $2 = ANY(shelves))
       ORDER BY COALESCE(date_read, date_added) DESC NULLS LAST LIMIT $3`,
      [authUserId, shelf, limit],
    );
    return result.rows;
  }

  /**
   * Years a public page may show: those among the newest finished books a
   * widget already serves, so a share link does not open up older history.
   */
  async finishedYears(
    authUserId: string,
  ): Promise<{ years: number[]; partial: boolean }> {
    const result = await this.db.query<{ years: number[]; partial: boolean }>(
      `WITH finished AS (
         SELECT ${DATE_READ} AS day, source FROM goodreads_books
         WHERE auth_user_id = $1 AND shelf = 'read'
       ), recent AS (
         SELECT day FROM finished WHERE day IS NOT NULL
         ORDER BY day DESC LIMIT ${PUBLIC_BOOK_LIMIT}
       )
       SELECT
         ARRAY(SELECT DISTINCT EXTRACT(YEAR FROM day)::int AS year
               FROM recent ORDER BY year DESC) AS years,
         (SELECT COUNT(*) >= ${PUBLIC_BOOK_LIMIT}
            AND COUNT(*) FILTER (WHERE source = 'csv') = 0
          FROM finished) AS partial`,
      [authUserId],
    );
    return result.rows[0] ?? { years: [], partial: false };
  }

  /** Live rows come first so that they win over an older export. */
  async finishedIn(authUserId: string, year: number): Promise<StackBook[]> {
    const result = await this.db.query<StackBook>(
      `SELECT goodreads_id AS "goodreadsId", title, author, shelf, rating,
        average_rating AS "averageRating",
        to_char(${DATE_READ}, 'YYYY-MM-DD') AS "dateRead", pages,
        -- An export stores the edition's year, which would misdate a classic.
        CASE WHEN source = 'rss' THEN year_published END AS "yearPublished"
       FROM goodreads_books
       WHERE auth_user_id = $1 AND shelf = 'read'
         AND EXTRACT(YEAR FROM ${DATE_READ}) = $2
       ORDER BY source DESC, ${DATE_READ}`,
      [authUserId, year],
    );
    return result.rows;
  }

  async search(authUserId: string, query: string, limit: number) {
    const result = await this.db.query(
      `SELECT title, author, isbn, isbn13, shelf, rating,
        date_read AS "dateRead", cover_url AS "coverUrl",
        goodreads_url AS "goodreadsUrl", pages,
        year_published AS "yearPublished"
       FROM goodreads_books
       WHERE auth_user_id = $1 AND (
         title ILIKE $2 OR author ILIKE $2 OR shelf ILIKE $2
         OR EXISTS (
           SELECT 1 FROM unnest(shelves) AS shelf_name
           WHERE shelf_name ILIKE $2
         )
       )
       ORDER BY title LIMIT $3`,
      [authUserId, `%${escapeLike(query)}%`, limit],
    );
    return result.rows;
  }

  async book(authUserId: string, value: string) {
    const result = await this.db.query(
      `SELECT title, author, isbn, isbn13, shelf, rating,
        average_rating AS "averageRating", date_read AS "dateRead", review,
        cover_url AS "coverUrl", goodreads_url AS "goodreadsUrl", pages,
        year_published AS "yearPublished"
       FROM goodreads_books
       WHERE auth_user_id = $1 AND (isbn = $2 OR isbn13 = $2 OR title ILIKE $3)
       ORDER BY CASE WHEN isbn = $2 OR isbn13 = $2 THEN 0 ELSE 1 END LIMIT 1`,
      [authUserId, value, `%${escapeLike(value)}%`],
    );
    return result.rows[0] ?? null;
  }

  async createWidget(
    authUserId: string,
    options: WidgetUpdate = {},
  ): Promise<WidgetConfig> {
    const result = await this.db.query<WidgetConfig>(
      `INSERT INTO widget_configs
        (widget_id, auth_user_id, enabled, allowed_shelves, show_ratings,
         show_reviews, show_stats, default_theme, default_layout)
       VALUES ($1, $2, $3, $4::text[], $5, $6, $7, $8, $9)
       RETURNING ${WIDGET_FIELDS}`,
      [
        newWidgetId(),
        authUserId,
        options.enabled ?? false,
        options.allowedShelves ?? [],
        options.showRatings ?? true,
        options.showReviews ?? false,
        options.showStats ?? true,
        options.defaultTheme ?? "editorial",
        options.defaultLayout ?? "shelf",
      ],
    );
    return result.rows[0]!;
  }

  async widgetsForUser(authUserId: string): Promise<WidgetConfig[]> {
    const result = await this.db.query<WidgetConfig>(
      `${WIDGET_SELECT} WHERE auth_user_id = $1 ORDER BY created_at ASC`,
      [authUserId],
    );
    return result.rows;
  }

  async widgetForUser(
    authUserId: string,
    widgetId: string,
  ): Promise<WidgetConfig | null> {
    const result = await this.db.query<WidgetConfig>(
      `${WIDGET_SELECT} WHERE auth_user_id = $1 AND widget_id = $2`,
      [authUserId, widgetId],
    );
    return result.rows[0] ?? null;
  }

  /**
   * Public widget lookup. Disabled widgets are invisible, so revoking one
   * takes effect without deleting its configuration.
   */
  async enabledWidgetWithProfile(
    widgetId: string,
  ): Promise<
    (WidgetConfig & { goodreadsUserId: string; profileUrl: string }) | null
  > {
    const result = await this.db.query<
      WidgetConfig & { goodreadsUserId: string; profileUrl: string }
    >(
      `SELECT ${WIDGET_FIELDS_JOINED},
        p.goodreads_user_id AS "goodreadsUserId",
        p.profile_url AS "profileUrl"
       FROM widget_configs w
       JOIN goodreads_profiles p ON p.auth_user_id = w.auth_user_id
       WHERE w.widget_id = $1 AND w.enabled = TRUE`,
      [widgetId],
    );
    return result.rows[0] ?? null;
  }

  async updateWidget(
    authUserId: string,
    widgetId: string,
    update: WidgetUpdate,
  ): Promise<WidgetConfig | null> {
    const values: unknown[] = [authUserId, widgetId];
    const sets: string[] = [];
    for (const key of Object.keys(update) as (keyof WidgetUpdate)[]) {
      const value = update[key];
      if (value === undefined) continue;
      const spec = WIDGET_UPDATE_COLUMNS[key];
      if (!spec) continue;
      values.push(value);
      sets.push(
        `${spec.column} = $${values.length}${spec.array ? "::text[]" : ""}`,
      );
    }
    if (!sets.length) return this.widgetForUser(authUserId, widgetId);
    sets.push("updated_at = NOW()");
    const result = await this.db.query<WidgetConfig>(
      `UPDATE widget_configs SET ${sets.join(", ")}
       WHERE auth_user_id = $1 AND widget_id = $2
       RETURNING ${WIDGET_FIELDS}`,
      values,
    );
    return result.rows[0] ?? null;
  }

  async rotateWidget(
    authUserId: string,
    widgetId: string,
  ): Promise<WidgetConfig | null> {
    const result = await this.db.query<WidgetConfig>(
      `UPDATE widget_configs SET widget_id = $3, updated_at = NOW()
       WHERE auth_user_id = $1 AND widget_id = $2
       RETURNING ${WIDGET_FIELDS}`,
      [authUserId, widgetId, newWidgetId()],
    );
    return result.rows[0] ?? null;
  }

  async deleteWidget(authUserId: string, widgetId: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM widget_configs
       WHERE auth_user_id = $1 AND widget_id = $2
       RETURNING widget_id`,
      [authUserId, widgetId],
    );
    return result.rows.length > 0;
  }

  async stats(authUserId: string, year?: number) {
    const values: unknown[] = [authUserId];
    const yearFilter = year
      ? ` AND EXTRACT(YEAR FROM NULLIF(date_read, '')::date) = $${values.push(year)}`
      : "";
    const result = await this.db.query(
      `SELECT COUNT(*)::int AS "booksRead",
        ROUND(AVG(NULLIF(rating, 0))::numeric, 2)::float AS "averageRating",
        MIN(date_read) AS "firstFinished", MAX(date_read) AS "lastFinished"
       FROM goodreads_books
       WHERE auth_user_id = $1 AND shelf = 'read'${yearFilter}`,
      values,
    );
    return result.rows[0] ?? null;
  }

  async readingBrief(authUserId: string, year?: number) {
    const values: unknown[] = [authUserId];
    const yearFilter = year
      ? ` AND EXTRACT(YEAR FROM NULLIF(date_read, '')::date) = $${values.push(year)}`
      : "";
    const [stats, authors, favorites, recent] = await Promise.all([
      this.stats(authUserId, year),
      this.db.query<{ author: string; count: number }>(
        `SELECT author, COUNT(*)::int AS count FROM goodreads_books
         WHERE auth_user_id = $1 AND shelf = 'read'${yearFilter}
         GROUP BY author ORDER BY count DESC, author ASC LIMIT 3`,
        values,
      ),
      this.db.query<{
        title: string;
        author: string;
        rating: number;
        dateRead: string | null;
      }>(
        `SELECT title, author, rating, date_read AS "dateRead" FROM goodreads_books
         WHERE auth_user_id = $1 AND shelf = 'read' AND rating > 0${yearFilter}
         ORDER BY rating DESC, date_read DESC NULLS LAST LIMIT 3`,
        values,
      ),
      this.db.query<{
        title: string;
        author: string;
        rating: number | null;
        dateRead: string | null;
      }>(
        `SELECT title, author, rating, date_read AS "dateRead" FROM goodreads_books
         WHERE auth_user_id = $1 AND shelf = 'read'${yearFilter}
         ORDER BY date_read DESC NULLS LAST LIMIT 3`,
        values,
      ),
    ]);
    const label = year ?? "Reading";
    const booksRead = Number(stats?.booksRead ?? 0);
    const averageRating = Number(stats?.averageRating ?? 0);
    const topAuthor = authors.rows[0];
    const favoriteLines = favorites.rows.length
      ? favorites.rows
          .map(
            (book) => `- *${book.title}* by ${book.author} — ${book.rating}/5`,
          )
          .join("\n")
      : "- Add Goodreads ratings to surface your favorites here.";
    const recentLines = recent.rows.length
      ? recent.rows
          .map((book) => `- *${book.title}* by ${book.author}`)
          .join("\n")
      : "- No finished books yet.";
    return {
      title: `${label} Reading Brief`,
      year: year ?? null,
      stats: { booksRead, averageRating: averageRating || null },
      topAuthors: authors.rows,
      favoriteBooks: favorites.rows,
      recentBooks: recent.rows,
      markdown: [
        `# ${label} Reading Brief`,
        "",
        `I finished ${booksRead} book${booksRead === 1 ? "" : "s"}.`,
        averageRating
          ? `My average rating was ${averageRating.toFixed(1)}/5.`
          : "I have not rated any finished books yet.",
        topAuthor
          ? `The author I returned to most was ${topAuthor.author} (${topAuthor.count} books).`
          : "",
        "",
        "## Favorites",
        favoriteLines,
        "",
        "## Most recent",
        recentLines,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  async cachedShelf(cacheKey: string): Promise<StoredBook[] | null> {
    const result = await this.db.query<{ payload: StoredBook[] }>(
      "SELECT payload FROM goodreads_rss_cache WHERE cache_key = $1 AND expires_at > NOW()",
      [cacheKey],
    );
    return result.rows[0]?.payload ?? null;
  }

  /** Whether the shelf was imported within the cache window. */
  async shelfIsFresh(cacheKey: string): Promise<boolean> {
    const result = await this.db.query(
      "SELECT 1 FROM goodreads_rss_cache WHERE cache_key = $1 AND expires_at > NOW()",
      [cacheKey],
    );
    return result.rows.length > 0;
  }

  async cacheShelf(cacheKey: string, books: StoredBook[]): Promise<void> {
    await this.db.query(
      `INSERT INTO goodreads_rss_cache (cache_key, payload, expires_at)
       VALUES ($1, $2::jsonb, NOW() + INTERVAL '15 minutes')
       ON CONFLICT (cache_key) DO UPDATE SET
         payload = EXCLUDED.payload, expires_at = EXCLUDED.expires_at`,
      [cacheKey, JSON.stringify(books)],
    );
  }

  async deleteUser(authUserId: string): Promise<void> {
    await this.transaction(async (db) => {
      await deleteAuthGraph(db, [authUserId]);
      await db.query("DELETE FROM goodreads_profiles WHERE auth_user_id = $1", [
        authUserId,
      ]);
      await db.query(
        "DELETE FROM goodreads_rss_cache WHERE cache_key LIKE $1",
        [`rss:${escapeLike(authUserId)}:%`],
      );
      await db.query(`DELETE FROM "user" WHERE id = $1`, [authUserId]);
    });
  }

  async purgeUnusedAnonymousUsers(cutoff: Date): Promise<number> {
    return this.transaction(async (db) => {
      const doomed = await db.query<{ id: string }>(
        `SELECT u.id FROM "user" u
         WHERE u."isAnonymous" IS TRUE
           AND u."createdAt" < $1
           AND NOT EXISTS (
             SELECT 1 FROM goodreads_profiles p WHERE p.auth_user_id = u.id
           )`,
        [cutoff],
      );
      const ids = doomed.rows.map((row) => row.id);
      if (!ids.length) return 0;
      await deleteAuthGraph(db, ids);
      await db.query(
        `DELETE FROM goodreads_rss_cache WHERE cache_key LIKE ANY($1::text[])`,
        [ids.map((id) => `rss:${escapeLike(id)}:%`)],
      );
      const deleted = await db.query(
        `DELETE FROM "user" WHERE id = ANY($1::text[]) RETURNING id`,
        [ids],
      );
      return deleted.rows.length;
    });
  }

  async purgeUnusedOauthClients(cutoff: Date): Promise<number> {
    const deleted = await this.db.query(
      `DELETE FROM "oauthClient" AS client
       WHERE client."userId" IS NULL
         AND (client."createdAt" IS NULL OR client."createdAt" < $1)
         AND NOT EXISTS (
           SELECT 1 FROM "oauthAccessToken" AS token
           WHERE token."clientId" = client."clientId"
         )
         AND NOT EXISTS (
           SELECT 1 FROM "oauthRefreshToken" AS token
           WHERE token."clientId" = client."clientId"
         )
         AND NOT EXISTS (
           SELECT 1 FROM "oauthConsent" AS consent
           WHERE consent."clientId" = client."clientId"
         )
       RETURNING client.id`,
      [cutoff],
    );
    return deleted.rows.length;
  }

  /**
   * Requests lock several counters in one statement, so a purge that waits for
   * row locks can deadlock with them. Skip locked rows: they are being renewed.
   */
  async purgeExpiredRateLimits(cutoff: Date): Promise<number> {
    const deleted = await this.db.query(
      `DELETE FROM abuse_rate_limits
       WHERE bucket IN (
         SELECT bucket FROM abuse_rate_limits
         WHERE reset_at < $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING bucket`,
      [cutoff],
    );
    return deleted.rows.length;
  }

  /** Every widget miss writes a cache row, so expired rows must not pile up. */
  async purgeExpiredRssCache(now: Date): Promise<number> {
    const deleted = await this.db.query(
      "DELETE FROM goodreads_rss_cache WHERE expires_at < $1 RETURNING cache_key",
      [now],
    );
    return deleted.rows.length;
  }

  private async transaction<T>(fn: (db: Database) => Promise<T>): Promise<T> {
    if (!this.db.transaction) return fn(this.db);
    return this.db.transaction(fn);
  }
}

async function deleteAuthGraph(db: Database, ids: string[]): Promise<void> {
  await db.query(
    `DELETE FROM "oauthAccessToken"
     WHERE "userId" = ANY($1::text[])
        OR "referenceId" = ANY($1::text[])
        OR "sessionId" IN (
          SELECT id FROM "session" WHERE "userId" = ANY($1::text[])
        )
        OR "refreshId" IN (
          SELECT id FROM "oauthRefreshToken"
          WHERE "userId" = ANY($1::text[])
             OR "referenceId" = ANY($1::text[])
             OR "sessionId" IN (
               SELECT id FROM "session" WHERE "userId" = ANY($1::text[])
             )
        )`,
    [ids],
  );
  await db.query(
    `DELETE FROM "oauthRefreshToken"
     WHERE "userId" = ANY($1::text[])
        OR "referenceId" = ANY($1::text[])
        OR "sessionId" IN (
          SELECT id FROM "session" WHERE "userId" = ANY($1::text[])
        )`,
    [ids],
  );
  await db.query(
    `DELETE FROM "oauthConsent"
     WHERE "userId" = ANY($1::text[]) OR "referenceId" = ANY($1::text[])`,
    [ids],
  );
  await db.query(
    `UPDATE "oauthClient" SET "userId" = NULL WHERE "userId" = ANY($1::text[])`,
    [ids],
  );
  await db.query(`DELETE FROM "session" WHERE "userId" = ANY($1::text[])`, [
    ids,
  ]);
  await db.query(`DELETE FROM "account" WHERE "userId" = ANY($1::text[])`, [
    ids,
  ]);
}

function bookValues(authUserId: string, book: StoredBook): unknown[] {
  return [
    authUserId,
    book.goodreadsId ?? "",
    book.title,
    book.author,
    book.isbn ?? null,
    book.isbn13 ?? null,
    book.shelf,
    book.rating ?? null,
    book.averageRating ?? null,
    book.dateRead ?? null,
    book.dateAdded ?? null,
    book.review ?? null,
    book.source,
    book.coverUrl ?? null,
    book.goodreadsUrl ?? null,
    book.pages ?? null,
    book.yearPublished ?? null,
    book.shelves ?? [],
  ];
}

function dedupeBooks(books: StoredBook[]): StoredBook[] {
  const byKey = new Map<string, StoredBook>();
  for (const book of books) {
    byKey.set(`${book.goodreadsId ?? ""}\0${book.shelf}\0${book.source}`, book);
  }
  return [...byKey.values()];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
