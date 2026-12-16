# @organized-chaos/goodreads-mcp

Turn your Goodreads history into private context for Claude Code, Codex, and
other MCP clients. Ask what to read next, surface the books you loved, or make
a Markdown-ready reading brief you can share. This package runs locally and
keeps your Goodreads connection details on your machine.

It uses Goodreads RSS feeds and optional Goodreads CSV exports. It does not
accept Goodreads passwords, session cookies, scrape Goodreads, or call private
Goodreads APIs.

Project website: [goodreads-mcp-chi.vercel.app](https://goodreads-mcp-chi.vercel.app/)

## Hosted server

To connect without a local install, add the hosted endpoint and sign in. Paste
your Goodreads profile URL on the connect page.

```sh
claude mcp add --transport http goodreads https://goodreads-mcp-chi.vercel.app/oauth/mcp
claude mcp login goodreads
```

```sh
codex mcp add goodreads --url https://goodreads-mcp-chi.vercel.app/oauth/mcp
codex mcp login goodreads
```

The sections below are the local server, which keeps Goodreads connection
details on your machine.

## Requirements

- Node.js 20 or newer
- Google Chrome or Chromium for the guided setup

## Guided setup

Run the command for the client you use:

```sh
npx -y @organized-chaos/goodreads-mcp setup --client claude
# or
npx -y @organized-chaos/goodreads-mcp setup --client codex
```

The helper opens a temporary browser window and finds your Goodreads profile
ID locally. For the hosted endpoint it saves the OAuth URL and does not write
your RSS key into the client config. Sign in directly on Goodreads; the helper
never reads or stores your Goodreads password or browser session cookies. It
asks before changing your local AI client configuration. Claude Code is updated
in `~/.claude.json` without putting the RSS key on the Claude process command
line. Codex is updated in `~/.codex/config.toml`.

## First prompts

Once connected, try one of these:

- “Create my reading brief for 2026 and make it ready to share.”
- “Which books did I rate five stars, and what do they have in common?”
- “Pick three books from my to-read shelf based on my favorite authors.”
- “Which unfinished series should I return to?”

Clients with MCP prompts can use `what_to_read_next`, `reading_year_in_review`,
`five_star_patterns`, and `website_bookshelf_widget`. The last prompt checks
your shelves and calls `get_widget_snippet` for HTML, React, SVG Markdown,
and a widget studio link. Set `GOODREADS_WIDGET_ID` to the enabled ID from
[/connect](https://goodreads-mcp-chi.vercel.app/connect) for live embeds.
When using that setting, supply the shared `shelf` explicitly.
Without a widget ID, the snippets link to your Goodreads shelf using your
public ID, or return a setup template if you only use a CSV export.

## Run the server

The server reads these values from the environment that launches your MCP
client:

```sh
export GOODREADS_USER_ID=12345678
export GOODREADS_RSS_KEY=your-rss-key
npx -y @organized-chaos/goodreads-mcp
```

The RSS key is optional when your Goodreads feed is public. Shelf RSS currently
returns 404, so point `GOODREADS_CSV_PATH` at a Goodreads library export. That
file can be the only setting: the server reads it for every tool, including
custom shelves, and uses it when an RSS request fails. Treat the RSS key like
a password and keep it out of source control, logs, and screenshots.

```sh
export GOODREADS_CSV_PATH="$HOME/goodreads_library_export.csv"
npx -y @organized-chaos/goodreads-mcp
```

### Claude Code

```sh
claude mcp add goodreads \
  --env GOODREADS_USER_ID=12345678 \
  --env GOODREADS_RSS_KEY=your-rss-key \
  -- npx -y @organized-chaos/goodreads-mcp
```

### Codex

Add this server to `~/.codex/config.toml`:

```toml
[mcp_servers.goodreads]
command = "npx"
args = ["-y", "@organized-chaos/goodreads-mcp"]

[mcp_servers.goodreads.env]
GOODREADS_USER_ID = "12345678"
GOODREADS_RSS_KEY = "your-rss-key"
```

Restart your MCP client after changing its configuration.

## Available tools

The server exposes tools for listing shelves, reading books, viewing current
and recent reading, calculating stats, creating a shareable `reading_brief`,
searching your library, and looking up book metadata through Open Library.

## Goodreads data limits

Goodreads RSS feeds contain roughly the most recent 100 books on a shelf, and
they currently return 404. Use a Goodreads CSV export with `GOODREADS_CSV_PATH`
for complete history, including custom shelves and reviews.

## License

MIT
