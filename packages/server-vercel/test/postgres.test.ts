import { expect, it } from "vitest";
import { LibraryRepository } from "../src/repository.js";
import { resetTestDatabase } from "./postgres.js";

it("reuses one instance and hands every test empty tables", async () => {
  const first = await resetTestDatabase();
  await new LibraryRepository(first.db).saveProfile(
    "auth-1",
    "42",
    "https://www.goodreads.com/user/show/42",
  );

  const second = await resetTestDatabase();

  expect(second.pg).toBe(first.pg);
  await expect(
    new LibraryRepository(second.db).profile("auth-1"),
  ).resolves.toBeNull();
});
