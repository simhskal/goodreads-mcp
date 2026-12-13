# Dependency updates

Dependabot groups routine updates weekly. Supported ecosystems share the
`routine-dependencies` group, so one routine PR can update application packages
and GitHub Actions together. Existing ignore rules remain in effect. Security
updates have their own wildcard group per ecosystem where GitHub supports security
updates: GitHub does not combine
security and routine updates or security updates across ecosystems.

The configuration takes effect after this change reaches the default branch.
Existing individual PRs are not automatically combined by changing the config.

## Combine existing Dependabot PRs

1. Open **Actions → Consolidate Dependabot updates → Run workflow** on the
   default branch.
2. Leave the PR selection blank to include all eligible updates, or enter
   comma-separated PR numbers to narrow the selection.
3. Review the resulting `automation/consolidate-dependencies` PR and wait for
   the repository's checks before merging it yourself.

Only open, non-draft Dependabot PRs from this repository and targeting its default
branch are eligible. The action updates one persistent branch with normal merges
and refuses unsafe conflicts or stale source heads. It retains the source PRs;
close them only after verifying their changes reached the default branch.

The runner uses the package manager pinned in `package.json`, or the exact
fallback in `.github/dependency-consolidation.json`, to validate a Node lockfile. Unsupported conflicts require manual resolution;
the action reports the affected file instead of discarding an update.

The workflow grants only `contents: write` and `pull-requests: write`. GitHub's
**Allow GitHub Actions to create and approve pull requests** setting must be on;
the workflow does not approve or merge PRs. With the built-in `GITHUB_TOKEN`,
GitHub may require **Approve workflows to run** on the generated PR. An optional
`DEPENDABOT_CONSOLIDATION_TOKEN` secret can use a dedicated GitHub App token or
fine-grained token with those repository permissions. Bundles that modify
`.github/workflows/` can additionally require **Workflows: write** on the dedicated
token (or the `workflow` scope for a classic token). A permission rejection is a
blocker; the action does not bypass it. Never paste a token
into workflow inputs or configuration files.

Automation validation runs strict YAML/schema checks, workflow lint, and the
runner's regression tests on changes to these files. Application CI still runs
according to the repository's existing workflows.
