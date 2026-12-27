# @organized-chaos/goodreads-mcp

## 0.4.1

### Patch Changes

- 5bc188d: Parse Goodreads library exports in about half the time.
- Updated dependencies [5bc188d]
  - @organized-chaos/goodreads-mcp-core@0.4.1

## 0.4.0

### Minor Changes

- 2ac9d39: Use an enabled widget ID for live embeds or link to a Goodreads shelf by public ID. Support string prompt arguments and guide readers from shelf selection to embed code.

### Patch Changes

- Updated dependencies [2ac9d39]
  - @organized-chaos/goodreads-mcp-core@0.4.0

## 0.3.0

### Minor Changes

- c6f8bc4: Add the `get_widget_snippet` tool, which returns embed code for a website bookshelf, and four starter MCP prompts: `what_to_read_next`, `reading_year_in_review`, `five_star_patterns`, and `website_bookshelf_widget`.

### Patch Changes

- 2350a90: Read a Goodreads library export from GOODREADS_CSV_PATH, including spreadsheet ISBNs, custom shelves, dates, ratings, and quoted reviews. Fall back to that export when shelf RSS fails, return a not-found result from get_book, and report the package version.
- Updated dependencies [2350a90]
- Updated dependencies [c6f8bc4]
  - @organized-chaos/goodreads-mcp-core@0.3.0

## 0.2.1

### Patch Changes

- 241367f: Add `mcpName` so the official MCP Registry can verify the published npm package.
- 01a3071: Point guided setup at the hosted OAuth endpoint and stop writing RSS keys into client config for that host.
- 919247f: Harden outbound RSS and Open Library fetches with timeouts, response size caps, and host-restricted redirects. Return stable public errors to MCP clients, bound shelf, search, user ID, and CSV inputs, and write Claude setup config without placing the RSS key on the process command line.
- Updated dependencies [919247f]
  - @organized-chaos/goodreads-mcp-core@0.2.1

## 0.2.0

### Minor Changes

- 63f162a: Add a fact-only, Markdown-ready reading brief and ship the npm package README
  so readers can discover setup and first prompts directly from npm.

### Patch Changes

- b149b8a: Add npm package READMEs and update scoped installation examples.
- Updated dependencies [b149b8a]
- Updated dependencies [63f162a]
  - @organized-chaos/goodreads-mcp-core@0.2.0

## 0.1.1

### Patch Changes

- 8249556: Publish the scoped Goodreads MCP packages under the organized-chaos namespace.
- Updated dependencies [8249556]
  - @organized-chaos/goodreads-mcp-core@0.1.1
