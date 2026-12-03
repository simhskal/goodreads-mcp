import { describe, expect, it } from "vitest";
import { StoredLibraryService } from "../src/library-service.js";
import type { LibraryRepository } from "../src/repository.js";

describe("hosted shelf listing", () => {
  it("includes custom shelves stored for the account", async () => {
    const repository = {
      async shelves() {
        return ["favorites", "read"];
      },
    } as unknown as LibraryRepository;
    const service = new StoredLibraryService(repository, "auth-1");

    await expect(service.listShelves()).resolves.toEqual([
      "currently-reading",
      "read",
      "to-read",
      "favorites",
    ]);
  });
});
