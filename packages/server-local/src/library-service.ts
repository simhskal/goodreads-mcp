import { GoodreadsRssLibraryService } from "@organized-chaos/goodreads-mcp-core";
import { readGoodreadsCsvFile } from "./csv-file.js";
import type { LocalServerConfig } from "./config.js";

export async function openLocalLibrary(
  config: LocalServerConfig,
): Promise<GoodreadsRssLibraryService> {
  const books = config.csvPath
    ? await readGoodreadsCsvFile(config.csvPath)
    : undefined;
  return new GoodreadsRssLibraryService({
    ...(config.userId ? { userId: config.userId } : {}),
    ...(config.rssKey ? { rssKey: config.rssKey } : {}),
    ...(config.widgetId ? { widgetId: config.widgetId } : {}),
    ...(books ? { books } : {}),
  });
}
