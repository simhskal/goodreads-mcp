import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { Database } from "../src/repository.js";

export interface TestDatabase {
  pg: PGlite;
  db: Database;
}

let shared: Promise<TestDatabase> | undefined;

/**
 * An empty, migrated database for one test. Starting PGlite and running every
 * migration costs about two CPU-seconds, so each test file starts one instance
 * and empties it between tests. Vitest isolates modules per file, so files
 * never share it. Do not close the returned instance or change its schema; use
 * `createTestDatabase` for that.
 */
export async function resetTestDatabase(): Promise<TestDatabase> {
  shared ??= createTestDatabase();
  const opened = await shared;
  const { rows } = await opened.pg.query<{ tables: string | null }>(
    `SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') AS tables
     FROM pg_tables WHERE schemaname = 'public'`,
  );
  if (rows[0]?.tables) {
    await opened.pg.exec(`TRUNCATE ${rows[0].tables} RESTART IDENTITY CASCADE`);
  }
  return opened;
}

export async function createTestDatabase(): Promise<TestDatabase> {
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
