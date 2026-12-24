# Private beta kit

Goal: watch 10 to 20 active Goodreads and MCP users set up Goodreads MCP unaided, log consented non-secret friction points, and fix the largest drop-off before launching on Product Hunt.

## Invite message (DM or email)

Subject: Quick favor: 3-minute test of Goodreads MCP

Hey [Name],

I built an open-source MCP server for Goodreads so you can ask Claude, Codex, or Cursor questions about your own shelves and ratings without sharing your Goodreads password. It uses Goodreads RSS feeds and an optional CSV export.

Before I launch it publicly, I am asking a small group of people who use both Goodreads and an MCP client to try setting it up cold so I can find where people get stuck.

If you have 3 minutes:

1. Start at https://goodreads-mcp-chi.vercel.app
2. Connect using whichever client you already use (Claude, Cursor, Claude Code, Codex, or local CLI)
3. Ask one real question about your library (for example: "Pick three books from my to-read shelf based on my five-star ratings")
4. Reply with two lines: which client you used, and any step that felt confusing or failed

Please do not send me your RSS key, profile export, or tokens. If something breaks, just describe the step and any error message.

Thanks,
[Your name]

## Unaided test protocol

1. Send only the link (`https://goodreads-mcp-chi.vercel.app`). Do not explain how to find a Goodreads profile URL or RSS key unless the tester asks after getting stuck.
2. Ask permission before recording their feedback in the log below.
3. Never ask for or store a tester's Goodreads user ID, RSS key, CSV file, or private book titles.
4. Track four milestones: landed on page, completed OAuth or local config, ran first tool call, tried widget (optional).
5. After 10 to 20 testers, sort failures by frequency and fix the top blocker before scheduling Product Hunt.

## Friction log (consented, non-secret notes only)

| Tester | Client | Mode (hosted/local) | First tool call succeeded | Time (min) | Where they hesitated or failed | Follow-up issue |
| ------ | ------ | ------------------- | ------------------------- | ---------- | ------------------------------ | --------------- |
| 1      |        |                     |                           |            |                                |                 |
| 2      |        |                     |                           |            |                                |                 |
| 3      |        |                     |                           |            |                                |                 |
| 4      |        |                     |                           |            |                                |                 |
| 5      |        |                     |                           |            |                                |                 |
| 6      |        |                     |                           |            |                                |                 |
| 7      |        |                     |                           |            |                                |                 |
| 8      |        |                     |                           |            |                                |                 |
| 9      |        |                     |                           |            |                                |                 |
| 10     |        |                     |                           |            |                                |                 |
