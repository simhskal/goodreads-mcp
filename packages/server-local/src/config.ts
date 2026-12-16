export interface LocalServerConfig {
  userId?: string;
  rssKey?: string;
  csvPath?: string;
  widgetId?: string;
}

const MAX_CSV_PATH_LENGTH = 4_096;

export function readConfig(
  env: NodeJS.ProcessEnv = process.env,
): LocalServerConfig {
  const userId = env.GOODREADS_USER_ID?.trim();
  const rssKey = env.GOODREADS_RSS_KEY?.trim();
  const csvPath = env.GOODREADS_CSV_PATH?.trim();
  const widgetId = env.GOODREADS_WIDGET_ID?.trim();

  if (!userId && !csvPath) {
    throw new Error("Set GOODREADS_USER_ID or GOODREADS_CSV_PATH.");
  }

  if (userId && !/^\d+$/.test(userId)) {
    throw new Error(
      "GOODREADS_USER_ID must contain only digits (for example, 12345678).",
    );
  }

  if (userId && userId.length > 20) {
    throw new Error("GOODREADS_USER_ID must be at most 20 digits.");
  }

  if (rssKey && !userId) {
    throw new Error("GOODREADS_RSS_KEY requires GOODREADS_USER_ID.");
  }

  if (rssKey && rssKey.length > 256) {
    throw new Error("GOODREADS_RSS_KEY must be at most 256 characters.");
  }

  if (
    csvPath &&
    (csvPath.length > MAX_CSV_PATH_LENGTH || csvPath.includes("\0"))
  ) {
    throw new Error(
      csvPath.includes("\0")
        ? "GOODREADS_CSV_PATH is not a valid file path."
        : "GOODREADS_CSV_PATH is too long.",
    );
  }

  return {
    ...(userId ? { userId } : {}),
    ...(rssKey ? { rssKey } : {}),
    ...(csvPath ? { csvPath } : {}),
    ...(widgetId ? { widgetId } : {}),
  };
}
