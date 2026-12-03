import { readFile, stat } from "node:fs/promises";
import {
  MAX_CSV_BYTES,
  parseGoodreadsCsv,
  safeClientMessage,
  type Book,
} from "@organized-chaos/goodreads-mcp-core";

export async function readGoodreadsCsvFile(csvPath: string): Promise<Book[]> {
  try {
    const info = await stat(csvPath);
    if (!info.isFile()) throw new Error("GOODREADS_CSV_PATH must be a file.");
    if (info.size > MAX_CSV_BYTES) {
      throw new Error("CSV exports must be no larger than 10 MB.");
    }
  } catch (error) {
    if (error instanceof Error && safeClientMessage(error)) throw error;
    throw new Error("GOODREADS_CSV_PATH does not point to a readable file.");
  }

  let text: string;
  try {
    text = await readFile(csvPath, "utf8");
  } catch {
    throw new Error("Could not read the Goodreads CSV export.");
  }

  try {
    return parseGoodreadsCsv(text);
  } catch (error) {
    if (error instanceof Error && safeClientMessage(error)) throw error;
    throw new Error("Could not read the Goodreads CSV export.");
  }
}
