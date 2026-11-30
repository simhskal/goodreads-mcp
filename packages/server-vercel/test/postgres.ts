import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { Database } from "../src/repository.js";

export async function createTestDatabase(): Promise<{
  pg: PGlite;
  db: Database;
}> {
  const pg = new PGlite();
  const directory = fileURLToPath(
    new URL("../../../migrations/", import.meta.url),
  );
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of names) {
    const migration = await readFile(
      fileURLToPath(new URL(`../../../migrations/${name}`, import.meta.url)),
      "utf8",
    );
    await pg.exec(migration);
  }
  const db: Database = {
    query: (text, values) => pg.query(text, values),
    transaction: (fn) =>
      pg.transaction((tx) =>
        fn({
          query: (text, values) => tx.query(text, values),
        }),
      ),
  };
  return { pg, db };
}
