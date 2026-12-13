"""Exercise real remote Git writes while replacing GitHub API calls only."""
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("consolidation_remote_subject", Path(__file__).resolve().parents[1] / "consolidate_dependabot.py")
subject = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = subject
SPEC.loader.exec_module(subject)


class RemoteTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.origin = self.root / "origin.git"
        self.seed = self.root / "seed"
        self.command("git", "init", "--bare", str(self.origin))
        self.command("git", "init", "-b", "main", str(self.seed))
        self.identity(self.seed)
        (self.seed / "package.json").write_text(json.dumps({"dependencies": {"a": "1.0.0", "b": "1.0.0"}}))
        self.git(self.seed, "add", "package.json")
        self.git(self.seed, "commit", "-m", "base")
        self.git(self.seed, "remote", "add", "origin", str(self.origin))
        self.git(self.seed, "push", "origin", "main")
        self.git(self.origin, "symbolic-ref", "HEAD", "refs/heads/main")
        self.pulls = []
        self.pr_exists = False
        self.fail_creation = False
        self.created = 0
        self.repo_name = "owner/repo"
        self.original_run = subject.run

    def command(self, *args, cwd=None):
        result = subprocess.run(args, cwd=cwd or self.root, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip()

    def git(self, cwd, *args):
        return self.command("git", "-C", str(cwd), *args)

    def identity(self, path):
        self.git(path, "config", "user.name", "Fixture")
        self.git(path, "config", "user.email", "fixture@example.invalid")

    def source(self, number, dependency, version):
        branch = "dependabot/" + dependency
        self.git(self.seed, "switch", "main")
        self.git(self.seed, "switch", "-c", branch)
        p = self.seed / "package.json"
        package = json.loads(p.read_text())
        package["dependencies"][dependency] = version
        p.write_text(json.dumps(package))
        self.git(self.seed, "add", "package.json")
        self.git(self.seed, "commit", "-m", "update " + dependency)
        sha = self.git(self.seed, "rev-parse", "HEAD")
        self.git(self.seed, "push", "origin", f"HEAD:refs/heads/{branch}", f"HEAD:refs/pull/{number}/head")
        pull = {"number": number, "title": "Update " + dependency, "url": f"https://example.invalid/{number}", "author": {"login": "app/dependabot", "is_bot": True}, "headRefName": branch, "headRefOid": sha, "baseRefName": "main", "baseRefOid": self.git(self.seed, "rev-parse", "main"), "isDraft": False, "headRepository": {"nameWithOwner": self.repo_name}, "state": "OPEN"}
        self.pulls.append(pull)
        return pull

    def checkout(self):
        path = self.root / ("checkout-" + str(len(list(self.root.glob("checkout-*")))))
        self.command("git", "clone", str(self.origin), str(path))
        self.identity(path)
        return path

    def fake_run(self, args, *, cwd, check=True, env=None):
        if args[0] != "gh":
            return self.original_run(args, cwd=cwd, check=check, env=env)
        if args[1:3] == ["pr", "list"]:
            data = list(self.pulls)
            if self.pr_exists:
                data += [{"number": 99, "url": "https://example.invalid/99", "headRefName": subject.BRANCH, "baseRefName": "main", "author": {"login": "owner"}, "headRepository": {"nameWithOwner": self.repo_name}}]
            return subprocess.CompletedProcess(args, 0, json.dumps(data), "")
        if args[1:3] == ["pr", "view"]:
            pull = next(p for p in self.pulls if p["number"] == int(args[3]))
            return subprocess.CompletedProcess(args, 0, json.dumps(pull), "")
        if args[1:3] == ["pr", "create"]:
            self.created += 1
            if self.fail_creation:
                return subprocess.CompletedProcess(args, 1, "", "PR creation disabled")
            self.pr_exists = True
            return subprocess.CompletedProcess(args, 0, "https://example.invalid/99\n", "")
        self.fail("Unexpected GitHub command: " + str(args))

    def execute(self, path):
        with patch.object(subject, "run", side_effect=self.fake_run):
            return subject.Consolidator(path, self.repo_name, "main", None).execute()

    def test_existing_branch_retains_owner_edits_and_new_default(self):
        first = self.source(1, "a", "1.1.0")
        self.execute(self.checkout())
        owner = self.checkout()
        self.git(owner, "switch", subject.BRANCH)
        (owner / "owner.txt").write_text("keep this edit\n")
        self.git(owner, "add", "owner.txt")
        self.git(owner, "commit", "-m", "owner addition")
        self.git(owner, "push", "origin", subject.BRANCH)
        self.git(self.seed, "switch", "main")
        (self.seed / "base.txt").write_text("new default\n")
        self.git(self.seed, "add", "base.txt")
        self.git(self.seed, "commit", "-m", "advance main")
        self.git(self.seed, "push", "origin", "main")
        second = self.source(2, "b", "1.2.0")
        result = self.execute(self.checkout())
        self.assertEqual(result["pr_url"], "https://example.invalid/99")
        branch = "refs/heads/" + subject.BRANCH
        package = json.loads(self.git(self.origin, "show", branch + ":package.json"))
        self.assertEqual(package["dependencies"], {"a": "1.1.0", "b": "1.2.0"})
        self.assertEqual(self.git(self.origin, "show", branch + ":owner.txt"), "keep this edit")
        self.assertEqual(self.git(self.origin, "show", branch + ":base.txt"), "new default")
        self.assertEqual(self.created, 1)
        for sha in (first["headRefOid"], second["headRefOid"]):
            self.git(self.origin, "merge-base", "--is-ancestor", sha, branch)

    def test_pr_creation_failure_can_retry_without_new_source_commits(self):
        self.source(1, "a", "1.1.0")
        self.fail_creation = True
        with self.assertRaises(subject.ConsolidationError):
            self.execute(self.checkout())
        self.fail_creation = False
        result = self.execute(self.checkout())
        self.assertEqual(result["pr_url"], "https://example.invalid/99")
        self.assertEqual(self.created, 2)

    def test_source_drift_prevents_remote_push(self):
        self.source(1, "a", "1.1.0")
        original = subject.Consolidator._recheck_sources
        def drift(instance):
            self.pulls[0]["headRefOid"] = "0" * 40
            original(instance)
        with patch.object(subject.Consolidator, "_recheck_sources", drift):
            with self.assertRaises(subject.ConsolidationError):
                self.execute(self.checkout())
        self.assertEqual(self.git(self.origin, "for-each-ref", "refs/heads/" + subject.BRANCH), "")

    def test_default_drift_prevents_remote_push(self):
        self.source(1, "a", "1.1.0")
        original = subject.Consolidator._recheck_sources
        def drift(instance):
            original(instance)
            self.git(self.seed, "switch", "main")
            (self.seed / "concurrent.txt").write_text("concurrent\n")
            self.git(self.seed, "add", "concurrent.txt")
            self.git(self.seed, "commit", "-m", "concurrent main")
            self.git(self.seed, "push", "origin", "main")
        with patch.object(subject.Consolidator, "_recheck_sources", drift):
            with self.assertRaises(subject.ConsolidationError):
                self.execute(self.checkout())
        self.assertEqual(self.git(self.origin, "for-each-ref", "refs/heads/" + subject.BRANCH), "")

    def test_remote_push_race_preserves_competing_commit(self):
        self.source(1, "a", "1.1.0")
        original = subject.Consolidator._recheck_sources
        competing = []
        def race(instance):
            original(instance)
            other = self.checkout()
            self.git(other, "switch", "-c", subject.BRANCH)
            (other / "competing.txt").write_text("preserve concurrent writer\n")
            self.git(other, "add", "competing.txt")
            self.git(other, "commit", "-m", "competing write")
            competing.append(self.git(other, "rev-parse", "HEAD"))
            self.git(other, "push", "origin", subject.BRANCH)
        with patch.object(subject.Consolidator, "_recheck_sources", race):
            with self.assertRaises(subject.ConsolidationError):
                self.execute(self.checkout())
        self.assertEqual(self.git(self.origin, "rev-parse", "refs/heads/" + subject.BRANCH), competing[0])
        self.assertFalse(self.pr_exists)


if __name__ == "__main__":
    unittest.main()
