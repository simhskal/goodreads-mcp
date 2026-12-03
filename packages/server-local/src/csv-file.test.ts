import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_CSV_BYTES } from "@organized-chaos/goodreads-mcp-core";
import { readGoodreadsCsvFile } from "./csv-file.js";

const directories: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "goodreads-csv-"));
  directories.push(directory);
  return directory;
}

describe("readGoodreadsCsvFile", () => {
  it("reads an export without logging its contents", async () => {
    const directory = await tempDir();
    const path = join(directory, "library.csv");
    const review = "secret-review-should-not-be-logged";
    await writeFile(
      path,
      `Title,Author,My Review,Exclusive Shelf\nLantern,Mina Cole,"${review}",read\n`,
      "utf8",
    );
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    const books = await readGoodreadsCsvFile(path);

    expect(books).toEqual([
      expect.objectContaining({ title: "Lantern", review }),
    ]);
    const output = JSON.stringify([logged.mock.calls, info.mock.calls]);
    expect(output).not.toContain(review);
    expect(output).not.toContain("Lantern");
  });

  it("reports a missing file without including a path or contents", async () => {
    const directory = await tempDir();
    await expect(
      readGoodreadsCsvFile(join(directory, "missing.csv")),
    ).rejects.toThrow("GOODREADS_CSV_PATH does not point to a readable file.");
    await expect(readGoodreadsCsvFile(directory)).rejects.toThrow(
      "GOODREADS_CSV_PATH must be a file.",
    );
  });

  it("rejects an export larger than 10 MB before reading it", async () => {
    const directory = await tempDir();
    const path = join(directory, "huge.csv");
    const handle = await open(path, "w");
    await handle.truncate(MAX_CSV_BYTES + 1);
    await handle.close();

    await expect(readGoodreadsCsvFile(path)).rejects.toThrow(
      "CSV exports must be no larger than 10 MB.",
    );
  });

  it("rejects a non-Goodreads file without echoing its cells", async () => {
    const directory = await tempDir();
    const path = join(directory, "notes.csv");
    await writeFile(path, "Name,Value\nsecret-cell,kept-out\n", "utf8");

    await expect(readGoodreadsCsvFile(path)).rejects.toThrow(
      "Invalid Goodreads CSV: expected Title and Author columns",
    );
  });
});
