# Releasing npm packages

The publishable packages are:

- `@organized-chaos/goodreads-mcp-core`
- `@organized-chaos/goodreads-mcp`

Versions are managed by Changesets. Add a `.changeset/*.md` file to a change
PR. After that PR merges, the release workflow opens a version PR. Merging the
version PR runs the checks, packs both packages, rejects unsafe manifests, and
publishes the core package before the CLI package.

The workflow publishes packed artifacts with npm's OIDC trusted publishing. It
does not store an npm token in GitHub. Each package must have a trusted
publisher configured for `release.yml`, repository `simhskal/goodreads-mcp`,
and the `main` branch workflow. npm requires a package to exist before its
trusted publisher can be configured, so the first scoped release requires a
one-time authenticated bootstrap; subsequent releases are automatic.

The publish script skips versions that are already on npm, including a version
it published earlier in the same run before `npm view` can see it. A publish
that npm rejects because that version is already published is treated as
success, so a partial release can be retried. After a real publish, the script
runs `changeset git-tag`. That command reads `CHANGESETS_OUTPUT` and writes one
`git-tag` event per untagged package, which the release workflow uses to push
tags and open GitHub releases. A dry run does not create tags.

Local validation:

```sh
pnpm changeset status
pnpm release:verify
pnpm publish -r --dry-run --no-git-checks
```

The `release-preview` CI job runs `pnpm release:dry-run` and that last command
on the `changeset-release/main` pull request and on any pull request that
changes `server.json` or a workspace `package.json`. The `validate` job runs
`pnpm check` on the same commit, so the preview does not repeat it.

On `main`, the release job runs `pnpm release:verify` once and then publishes
what it built with `pnpm release:publish`. That script has no checks of its
own. To publish by hand, use `pnpm release`, which checks and builds first.

## MCP Registry

npm publish does not list the server in the official MCP Registry. The release
workflow's version step is `pnpm run version`: it runs `changeset version`,
then copies the `@organized-chaos/goodreads-mcp` version into `server.json`
(`version` and every `packages[].version`) and into the MCP server card, and
formats both so the version PR passes `format:check`. Version PRs include that
update.
`pnpm check` fails when the files differ. Run `mcp-publisher publish` only
after that version is on npm and its `package.json` contains `mcpName`. The
namespace is `io.github.chaosorganized/goodreads-mcp`. Publish it as an Owner
of the `chaosorganized` GitHub organization, using
`mcp-publisher login github --token` with a token that can read organization
membership. The device-flow login cannot publish that organization namespace.
The checklist is in
[CONTRIBUTING.md](CONTRIBUTING.md#list-the-server-in-directories).
