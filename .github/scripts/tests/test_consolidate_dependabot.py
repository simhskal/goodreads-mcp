"""Regression tests for the copyable Dependabot consolidation runner."""

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "consolidate_dependabot.py"
SPEC = importlib.util.spec_from_file_location("consolidate_dependabot", SCRIPT)
assert SPEC and SPEC.loader
consolidator = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = consolidator
SPEC.loader.exec_module(consolidator)


class SelectionTests(unittest.TestCase):
    def test_selection_is_numeric_and_deduplicated(self):
        self.assertEqual(consolidator.parse_selection("12, 14 27"), {12, 14, 27})
        self.assertIsNone(consolidator.parse_selection("  "))
        with self.assertRaises(consolidator.ConsolidationError):
            consolidator.parse_selection("12,12")
        with self.assertRaises(consolidator.ConsolidationError):
            consolidator.parse_selection("12; rm -rf /")

    def test_eligible_includes_github_dependabot_app_identity_only(self):
        def pull(number, *, login="app/dependabot", is_bot=True, draft=False, base="main", head="acme/demo"):
            return {
                "number": number,
                "author": {"login": login, "is_bot": is_bot},
                "headRepository": {"nameWithOwner": head},
                "baseRefName": base,
                "isDraft": draft,
            }

        rows = [pull(1), pull(2, draft=True), pull(3, login="alice", is_bot=False), pull(4, base="release"), pull(5, head="alice/demo")]
        result = consolidator.eligible_pulls(rows, repo="acme/demo", base="main", selection=None)
        self.assertEqual([p["number"] for p in result], [1])
        with self.assertRaisesRegex(consolidator.ConsolidationError, "ineligible"):
            consolidator.eligible_pulls(rows, repo="acme/demo", base="main", selection={5})

    def test_explicit_selection_narrows_automatic_scope(self):
        rows = [
            {"number": n, "author": {"login": "dependabot[bot]"}, "headRepository": {"nameWithOwner": "acme/demo"}, "baseRefName": "main", "isDraft": False}
            for n in (2, 4, 9)
        ]
        result = consolidator.eligible_pulls(rows, repo="acme/demo", base="main", selection={4})
        self.assertEqual([p["number"] for p in result], [4])


class MergeTests(unittest.TestCase):
    def test_manifest_merge_keeps_independent_changes_and_newer_dependency(self):
        base = {"dependencies": {"next": "^15.4.0", "react": "^18.2.0"}, "scripts": {"build": "next build"}}
        ours = {"dependencies": {"next": "^16.2.0", "react": "^18.2.0"}, "scripts": {"build": "next build"}}
        theirs = {"dependencies": {"next": "^16.1.0", "react": "^19.0.0"}, "scripts": {"build": "next build"}}
        merged = consolidator.merge_json(base, ours, theirs, manifest=True)
        self.assertEqual(merged["dependencies"], {"next": "^16.2.0", "react": "^19.0.0"})

    def test_lock_record_winner_keeps_version_and_integrity_from_same_side(self):
        base = {"packages": {"node_modules/nanoid": {"version": "3.3.7", "integrity": "base"}}}
        ours = {"packages": {"node_modules/nanoid": {"version": "3.3.8", "integrity": "ours-integrity"}}}
        theirs = {"packages": {"node_modules/nanoid": {"version": "3.3.9", "integrity": "theirs-integrity"}}}
        merged = consolidator.merge_json(base, ours, theirs)
        self.assertEqual(merged["packages"]["node_modules/nanoid"], {"version": "3.3.9", "integrity": "theirs-integrity"})

    def test_prerelease_version_conflict_is_blocked(self):
        base = {"dependencies": {"next": "^16.0.0-beta.1"}}
        ours = {"dependencies": {"next": "^16.0.0-beta.10"}}
        theirs = {"dependencies": {"next": "^16.0.0-beta.2"}}
        with self.assertRaisesRegex(consolidator.JsonMergeConflict, "unsupported conflicting version"):
            consolidator.merge_json(base, ours, theirs, manifest=True)

    def test_npm_lock_refresh_guard_covers_legacy_dependencies_and_rejects_downgrades(self):
        before = json.dumps({"dependencies": {"nanoid": {"version": "3.3.9"}}})
        after = json.dumps({"dependencies": {"nanoid": {"version": "3.3.8"}}})
        with self.assertRaisesRegex(consolidator.ConsolidationError, "lower lockfile versions"):
            consolidator.ensure_no_npm_lock_downgrade(before, after)

    def test_npm_lock_refresh_guard_blocks_unprovable_versions(self):
        before = json.dumps({"packages": {"node_modules/nanoid": {"version": "3.3.9-beta.2"}}})
        after = json.dumps({"packages": {"node_modules/nanoid": {"version": "3.3.9-beta.10"}}})
        with self.assertRaisesRegex(consolidator.ConsolidationError, "unsupported npm lock version"):
            consolidator.ensure_no_npm_lock_downgrade(before, after)

    def test_lock_only_security_target_survives_clean_git_aggregation(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory)
            self.git(repo, "init", "-b", "main")
            self.git(repo, "config", "user.name", "Consolidation test")
            self.git(repo, "config", "user.email", "test@example.invalid")
            (repo / "package.json").write_text('{"name":"fixture","version":"1.0.0"}\n')
            base_lock = {"lockfileVersion": 3, "packages": {"": {"name": "fixture"}, "node_modules/nanoid": {"version": "3.3.7"}}}
            (repo / "package-lock.json").write_text(json.dumps(base_lock, indent=2) + "\n")
            self.git(repo, "add", "package.json", "package-lock.json")
            self.git(repo, "commit", "-m", "base")
            self.git(repo, "switch", "-c", "dependabot/security-update")
            patched = json.loads((repo / "package-lock.json").read_text())
            patched["packages"]["node_modules/nanoid"]["version"] = "3.3.9"
            (repo / "package-lock.json").write_text(json.dumps(patched, indent=2) + "\n")
            self.git(repo, "add", "package-lock.json")
            self.git(repo, "commit", "-m", "security: update transitive nanoid")
            source_sha = self.git(repo, "rev-parse", "HEAD")
            self.git(repo, "switch", "main")
            self.git(repo, "switch", "-c", consolidator.BRANCH)
            (repo / "unique.txt").write_text("preserve existing consolidation work\n")
            self.git(repo, "add", "unique.txt")
            self.git(repo, "commit", "-m", "preserve unique aggregate change")

            result = consolidator.merge_source_commit(repo, source_sha, 7, "security-only lock update")

            self.assertEqual(result, "merged")
            merged_lock = json.loads((repo / "package-lock.json").read_text())
            self.assertEqual(merged_lock["packages"]["node_modules/nanoid"]["version"], "3.3.9")
            self.assertEqual(json.loads((repo / "package.json").read_text())["version"], "1.0.0")
            self.assertEqual((repo / "unique.txt").read_text(), "preserve existing consolidation work\n")
            self.assertEqual(self.git(repo, "status", "--porcelain"), "")

    def test_pnpm_deduplicates_only_identical_snapshot_entries(self):
        source = """lockfileVersion: '9.0'\npackages:\n  nanoid@3.3.9:\n    resolution: {integrity: sha512-fixed}\n  nanoid@3.3.9:\n    resolution: {integrity: sha512-fixed}\nsnapshots:\n  nanoid@3.3.9:\n    optional: true\n  nanoid@3.3.9:\n    optional: true\n"""
        normalized, changed = consolidator.deduplicate_identical_pnpm_entries(source)
        self.assertTrue(changed)
        self.assertEqual(normalized.count("  nanoid@3.3.9:"), 2)
        self.assertIn("resolution: {integrity: sha512-fixed}", normalized)
        self.assertIn("optional: true", normalized)

    def test_pnpm_does_not_deduplicate_different_entry_content(self):
        source = """lockfileVersion: '9.0'\npackages:\n  nanoid@3.3.9:\n    resolution: {integrity: sha512-a}\n  nanoid@3.3.9:\n    resolution: {integrity: sha512-b}\n"""
        with self.assertRaisesRegex(consolidator.ConsolidationError, "different content"):
            consolidator.deduplicate_identical_pnpm_entries(source)

    @staticmethod
    def git(repo, *args):
        result = subprocess.run(["git", *args], cwd=repo, text=True, capture_output=True)
        if result.returncode:
            raise AssertionError(result.stderr)
        return result.stdout.strip()



    def test_pnpm_deduplicates_inline_empty_snapshot_and_keeps_following_block(self):
        source = """lockfileVersion: '9.0'
packages:
  lodash@4.18.1:
    resolution: {integrity: sha512-lodash}
  lodash@4.18.1:
    resolution: {integrity: sha512-lodash}
snapshots:
  lodash@4.18.1: {}
  lodash@4.18.1: {}
  nanoid@4.1.0:
    dependencies:
      another: 1.0.0
"""
        normalized, changed = consolidator.deduplicate_identical_pnpm_entries(source)
        self.assertTrue(changed)
        self.assertEqual(normalized.count("  lodash@4.18.1:"), 2)
        self.assertIn("  nanoid@4.1.0:\n    dependencies:\n      another: 1.0.0", normalized)

    def test_pnpm_blocks_different_inline_snapshot_content(self):
        source = """lockfileVersion: '9.0'
snapshots:
  lodash@4.18.1: {}
  lodash@4.18.1: { optional: true }
"""
        with self.assertRaisesRegex(consolidator.ConsolidationError, "different content"):
            consolidator.deduplicate_identical_pnpm_entries(source)

    def test_pnpm_inline_key_can_contain_npm_alias_colon(self):
        source = """lockfileVersion: '9.0'
snapshots:
  alias@npm:real-package@1.0.0: {}
  alias@npm:real-package@1.0.0: {}
"""
        normalized, changed = consolidator.deduplicate_identical_pnpm_entries(source)
        self.assertTrue(changed)
        self.assertEqual(normalized.count("alias@npm:real-package@1.0.0"), 1)


if __name__ == "__main__":
    unittest.main()
