import { describe, expect, it } from "vitest";
import { readConfig } from "./config.js";

describe("readConfig", () => {
  it("reads and trims the Goodreads identity", () => {
    expect(
      readConfig({
        GOODREADS_USER_ID: " 12345 ",
        GOODREADS_RSS_KEY: " secret ",
      }),
    ).toEqual({ userId: "12345", rssKey: "secret" });
  });

  it("allows a public feed without an RSS key", () => {
    expect(readConfig({ GOODREADS_USER_ID: "12345" })).toEqual({
      userId: "12345",
    });
  });

  it("accepts a library export without a Goodreads user ID", () => {
    expect(readConfig({ GOODREADS_CSV_PATH: " /tmp/library.csv " })).toEqual({
      csvPath: "/tmp/library.csv",
    });
  });

  it("requires a user ID or a library export", () => {
    expect(() => readConfig({})).toThrow(
      "Set GOODREADS_USER_ID or GOODREADS_CSV_PATH.",
    );
    expect(() =>
      readConfig({
        GOODREADS_CSV_PATH: "/tmp/library.csv",
        GOODREADS_RSS_KEY: "secret",
      }),
    ).toThrow("GOODREADS_RSS_KEY requires GOODREADS_USER_ID.");
    expect(() => readConfig({ GOODREADS_CSV_PATH: "a".repeat(4097) })).toThrow(
      "GOODREADS_CSV_PATH is too long.",
    );
  });

  it("requires a numeric Goodreads user ID", () => {
    expect(() => readConfig({ GOODREADS_USER_ID: "user-name" })).toThrow(
      "must contain only digits",
    );
    expect(() => readConfig({ GOODREADS_USER_ID: "1".repeat(21) })).toThrow(
      "at most 20 digits",
    );
    expect(() =>
      readConfig({
        GOODREADS_USER_ID: "12345",
        GOODREADS_RSS_KEY: "k".repeat(257),
      }),
    ).toThrow("at most 256");
  });
});
