---
"@organized-chaos/goodreads-mcp-core": patch
"@organized-chaos/goodreads-mcp": patch
---

Read a Goodreads library export from GOODREADS_CSV_PATH, including spreadsheet ISBNs, custom shelves, dates, ratings, and quoted reviews. Fall back to that export when shelf RSS fails, return a not-found result from get_book, and report the package version.
