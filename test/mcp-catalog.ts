import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { expect } from "vitest";

export async function expectCatalog(client: Client, oauth: boolean) {
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name).sort()).toEqual([
    ...(oauth ? ["configure_widget", "delete_account"] : []),
    "get_book",
    "get_currently_reading",
    "get_reading_list",
    "get_recently_read",
    "get_widget_snippet",
    "list_shelves",
    "reading_brief",
    "reading_stats",
    "search_library",
  ]);
  const { prompts } = await client.listPrompts();
  expect(prompts.map(({ name }) => name).sort()).toEqual([
    "five_star_patterns",
    "reading_year_in_review",
    "website_bookshelf_widget",
    "what_to_read_next",
  ]);
  for (const [name, args, expected] of [
    ["what_to_read_next", { limit: "2" }, "Recommend 2 books"],
    ["reading_year_in_review", { year: "2024" }, "reading_brief for 2024"],
    ["five_star_patterns", {}, "search_library"],
  ] as const) {
    const prompt = await client.getPrompt({ name, arguments: args });
    expect(prompt.messages[0]?.content).toMatchObject({
      type: "text",
      text: expect.stringContaining(expected),
    });
  }

  const widget = await client.getPrompt({
    name: "website_bookshelf_widget",
    arguments: { shelf: "read", layout: "grid", theme: "dark" },
  });
  expect(widget.messages[0]?.content).toMatchObject({
    type: "text",
    text: expect.stringMatching(
      /list_shelves.*shelf "read".*get_widget_snippet.*layout "grid".*theme "dark"/,
    ),
  });
}

export function toolJson(result: unknown) {
  const { content, isError } = CallToolResultSchema.parse(result);
  expect(isError).not.toBe(true);
  const block = content[0];
  if (block?.type !== "text") throw new Error("Expected a text result");
  return JSON.parse(block.text);
}
