import assert from "node:assert/strict";
import { test } from "vitest";
import { parseDate } from "../src/util.js";
test("CSV calendar dates stay in UTC and cannot roll into another month", () => {
  assert.equal(parseDate(" 2024/2/29 "), "2024-02-29T00:00:00.000Z");
  for (const input of [
    "2023/2/29",
    "2024/4/31",
    "2024/13/1",
    "Not Set",
    "",
    undefined,
  ])
    assert.equal(parseDate(input), undefined);
});
test("RFC timestamps preserve the instant", () => {
  assert.equal(
    parseDate("Wed, 01 May 2024 23:30:00 -0700"),
    "2024-05-02T06:30:00.000Z",
  );
});
