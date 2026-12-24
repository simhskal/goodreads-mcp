# Goodreads MCP launch kit

Everything needed for directory listings, Product Hunt, X, and LinkedIn.

## Visual assets

- Square icon (512x512): `launch/product-hunt-icon.png`
- Gallery 1 (1270x760): `launch/gallery-1-hero.png`
- Gallery 2 (1270x760): `launch/gallery-2-widget-studio.png`
- Gallery 3 (1270x760): `launch/gallery-3-live-demo.png`
- Gallery 4 (1270x760): `launch/gallery-4-dark-setup.png`
- Walkthrough video (48s, 1280x720, H.264): `launch/demo-video.mp4`
- Social preview card (1200x630): `public/og-image.png`

## Directory listings

Run these two steps after deploying the latest `main` to Vercel.

### Official MCP Registry

`server.json` is synced to `0.3.0`, and `@organized-chaos/goodreads-mcp@0.3.0` is live on npm with `mcpName` set to `io.github.chaosorganized/goodreads-mcp`. Publish as an Owner of the `chaosorganized` GitHub organization with a classic PAT (`read:org`) or a fine-grained PAT with Organization Members read-only permission:

```sh
brew install mcp-publisher
mcp-publisher login github --token "$GITHUB_PAT"
mcp-publisher publish
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.chaosorganized/goodreads-mcp"
```

### Smithery

1. Deploy `main` so `https://goodreads-mcp-chi.vercel.app/.well-known/mcp/server-card.json` is live.
2. Open `https://smithery.ai/new` and submit `https://goodreads-mcp-chi.vercel.app/oauth/mcp`.
3. Skip connection settings. Readers sign in with OAuth.

## Product Hunt

### Name

Goodreads MCP

### Tagline (55 characters)

Make your Goodreads history usable by your AI and site.

### Short description (244 characters)

Connect your Goodreads shelves to Claude, Codex, or Cursor without sharing your Goodreads password. Ask what to read next, build a reading brief from your real ratings, and embed a live bookshelf widget on your website or GitHub profile.

### Topics

Artificial Intelligence, Books, Developer Tools, Open Source, Productivity

### Gallery captions

1. Preview your own shelves and ask real reading questions before connecting anything.
2. Style a live bookshelf widget for a personal site, React app, or GitHub README.
3. Every answer cites books, ratings, and pages straight from your connected library.
4. One click for Claude and Cursor, one command for Claude Code, Codex, or a local CLI install.

### Maker first comment

Hi everyone,

Goodreads retired its public API years ago, which left years of reading history trapped behind a slow web UI. Most workarounds ask for your Goodreads password, grab session cookies, or scrape pages. I did not want to hand my login to a third-party server, and I did not want to ask anyone else to either.

Goodreads MCP uses only the two channels Goodreads still gives every reader: per-shelf RSS feeds and your manual CSV library export. Open Library fills in ISBN metadata when you look up a specific book.

Once connected, your AI client gets nine tools for your library:

- List shelves, currently reading, and recently finished books
- Search your own books by title, author, ISBN, or custom shelf
- Pull reading stats and generate a fact-only Markdown reading brief
- Generate embed snippets for a live bookshelf on your website or GitHub README

You can use it in two ways:

1. Hosted OAuth endpoint at https://goodreads-mcp-chi.vercel.app/oauth/mcp for Claude, Cursor, Claude Code, and Codex. Your optional RSS key is encrypted before storage, and `delete_account` wipes everything.
2. Local stdio server via `npx -y @organized-chaos/goodreads-mcp` if you want your library to stay on your own machine.

The entire repo is MIT-licensed at https://github.com/simhskal/goodreads-mcp.

If you try connecting your library, I would love to hear which client you used and whether any step in setup got in your way.

## X launch thread

### Post 1

I built Goodreads MCP so your AI can actually answer questions from your own reading history.

Ask Claude, Codex, or Cursor what to read next from your to-read shelf, find patterns in your five-star books, or put a live bookshelf on your site.

No Goodreads password. No cookies. No scraping.

https://goodreads-mcp-chi.vercel.app

(Attach `launch/demo-video.mp4`)

### Post 2

Goodreads shut down its public API, so Goodreads MCP reads only what Goodreads still gives you:

- Per-shelf RSS feeds for live shelves
- Optional CSV export for complete history and reviews beyond the 100-item RSS cap
- Open Library for ISBN details

If you keep it hosted, the RSS key is encrypted on the server. If you prefer local, run `npx -y @organized-chaos/goodreads-mcp`.

### Post 3

You can also embed a live shelf on your personal site, blog, or GitHub profile README using a revocable widget id, so your private RSS key never appears in client HTML.

Four themes, four layouts, plus a "Copy for your agent" button that writes the snippet into your repo.

(Attach `launch/gallery-2-widget-studio.png`)

### Post 4

Setup takes about a minute:

- Claude and Cursor: one-click connector install
- Claude Code: `claude mcp add --transport http goodreads https://goodreads-mcp-chi.vercel.app/oauth/mcp`
- Codex: `codex mcp add goodreads --url https://goodreads-mcp-chi.vercel.app/oauth/mcp`
- Open source (MIT): https://github.com/simhskal/goodreads-mcp

If you try it, reply with the first question you asked your library.

## LinkedIn post

Most of us log books on Goodreads for years, then forget half of what we read when someone asks for a recommendation.

I built Goodreads MCP to make a reader's own Goodreads history usable in Claude, Codex, and Cursor without collecting a Goodreads password or scraping pages.

How it works:

- Reads only your Goodreads shelf RSS feeds and optional CSV library export.
- Runs as a hosted OAuth 2.1 MCP server (one-click install for Claude and Cursor, one command for Claude Code and Codex) or locally on your machine via `npx -y @organized-chaos/goodreads-mcp`.
- Answers questions grounded in your ratings, authors, and shelves: what to read next from your to-read list, patterns across five-star books, reading pace by year, and a shareable Markdown reading brief.
- Includes an embeddable bookshelf widget for personal websites, React apps, and GitHub profile READMEs backed by a revocable widget id so your RSS key stays private.

Try the interactive demo (no login needed) or connect your own library:
https://goodreads-mcp-chi.vercel.app

Source code (MIT):
https://github.com/simhskal/goodreads-mcp

(Attach `launch/demo-video.mp4` or `launch/gallery-1-hero.png`)
