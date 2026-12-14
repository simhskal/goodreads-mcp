#!/usr/bin/env python3
"""Safely combine eligible Dependabot updates into one persistent PR branch."""

from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

BRANCH = "automation/consolidate-dependencies"
DEPENDENCY_GROUPS = {"dependencies", "devDependencies", "peerDependencies", "optionalDependencies"}
LOCKFILES = {
    "npm": {"package-lock.json", "npm-shrinkwrap.json"},
    "pnpm": {"pnpm-lock.yaml"},
    "yarn": {"yarn.lock"},
}
EXECUTABLE_MANAGER_CONFIGS = {".npmrc", ".pnpmfile.cjs", ".yarnrc.yml"}
VERSION_SPEC = re.compile(r"^(?P<prefix>[~^]?)v?(?P<major>0|[1-9]\d*)\.(?P<minor>0|[1-9]\d*)\.(?P<patch>0|[1-9]\d*)(?P<pre>-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")
MISSING = object()


class ConsolidationError(RuntimeError):
    pass


class JsonMergeConflict(ConsolidationError):
    pass


def run(args: list[str], *, cwd: Path, check: bool = True, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(args, cwd=cwd, env=env, text=True, capture_output=True)
    if check and proc.returncode:
        detail = proc.stderr.strip() or proc.stdout.strip() or f"exit {proc.returncode}"
        for name in ("GH_TOKEN", "GITHUB_TOKEN", "DEPENDABOT_CONSOLIDATION_TOKEN"):
            secret = os.environ.get(name)
            if secret:
                detail = detail.replace(secret, "[redacted]")
        raise ConsolidationError(f"{shlex.join(args)} failed: {detail}")
    return proc


def git(repo: Path, *args: str, check: bool = True) -> str:
    proc = run(["git", *args], cwd=repo, check=check)
    return proc.stdout.strip()


def package_manager_env() -> dict[str, str]:
    """Keep repository installs from inheriting workflow/GitHub credentials."""
    return {
        key: value
        for key, value in os.environ.items()
        if key not in {"GH_TOKEN", "GITHUB_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL"}
        and not any(marker in key.upper() for marker in ("TOKEN", "PASSWORD", "SECRET"))
    }


def parse_selection(value: str | None) -> set[int] | None:
    """None means automatic selection; a set narrows it to those PR numbers."""
    if value is None or not value.strip():
        return None
    parts = [part.strip() for part in re.split(r"[,\s]+", value.strip()) if part.strip()]
    if not parts or any(not part.isdecimal() or int(part) < 1 for part in parts):
        raise ConsolidationError("PR selection must be comma- or space-separated positive numbers")
    selected = [int(part) for part in parts]
    if len(selected) != len(set(selected)):
        raise ConsolidationError("PR selection contains duplicate numbers")
    return set(selected)


def eligible_pulls(pulls: Iterable[dict[str, Any]], *, repo: str, base: str, selection: set[int] | None) -> list[dict[str, Any]]:
    eligible: list[dict[str, Any]] = []
    rejected: dict[int, str] = {}
    for pull in pulls:
        number = int(pull["number"])
        author = (pull.get("author") or {}).get("login")
        head_repo = (pull.get("headRepository") or {}).get("nameWithOwner")
        reasons = []
        if not ((author == "dependabot[bot]") or (author == "app/dependabot" and (pull.get("author") or {}).get("is_bot") is True)):
            reasons.append("not authored by Dependabot")
        if pull.get("isDraft"):
            reasons.append("draft")
        if pull.get("baseRefName") != base:
            reasons.append(f"base is {pull.get('baseRefName')}")
        if head_repo != repo:
            reasons.append("head is not in this repository")
        if reasons:
            rejected[number] = ", ".join(reasons)
        else:
            eligible.append(pull)
    if selection is not None:
        by_number = {int(p["number"]): p for p in eligible}
        invalid = {n: rejected.get(n, "not found among open pull requests") for n in selection if n not in by_number}
        if invalid:
            detail = "; ".join(f"#{n}: {reason}" for n, reason in sorted(invalid.items()))
            raise ConsolidationError(f"Explicit selection includes ineligible pull requests: {detail}")
        eligible = [by_number[n] for n in selection]
    return sorted(eligible, key=lambda p: int(p["number"]))


def _semver_key(value: Any) -> tuple[Any, ...] | None:
    if not isinstance(value, str):
        return None
    match = VERSION_SPEC.fullmatch(value)
    if not match:
        return None
    pre = match.group("pre")
    # Block prerelease conflicts rather than risk an incorrect lexical ordering
    # (for example beta.10 versus beta.2).
    if pre is not None:
        return None
    return (int(match.group("major")), int(match.group("minor")), int(match.group("patch")), 1, "")


def _is_dependency_path(path: tuple[str, ...]) -> bool:
    return len(path) >= 2 and path[-2] in DEPENDENCY_GROUPS


def _is_lock_package_object(path: tuple[str, ...]) -> bool:
    return len(path) >= 2 and path[0] in ("packages", "dependencies") and path[-1] != "" and "node_modules/" in "/".join(path)


def _choose_newer_version(ours: Any, theirs: Any, path: tuple[str, ...]) -> Any:
    ours_key, theirs_key = _semver_key(ours), _semver_key(theirs)
    if ours_key is None or theirs_key is None:
        raise JsonMergeConflict(f"unsupported conflicting version values at {'.'.join(path)}: {ours!r} vs {theirs!r}")
    if ours_key == theirs_key:
        if ours != theirs:
            raise JsonMergeConflict(f"different version ranges with the same target at {'.'.join(path)}: {ours!r} vs {theirs!r}")
        return ours
    return ours if ours_key > theirs_key else theirs


def merge_json(base: Any, ours: Any, theirs: Any, *, path: tuple[str, ...] = (), manifest: bool = False) -> Any:
    """Three-way JSON merge; resolve only known version conflicts by choosing newer."""
    if ours == theirs:
        return ours
    if ours == base:
        return theirs
    if theirs == base:
        return ours

    # Resolve a whole lock package record before descending so version,
    # integrity, and resolved URL always come from the same side.
    if not manifest and _is_lock_package_object(path) and all(isinstance(v, dict) and isinstance(v.get("version"), str) for v in (base, ours, theirs)):
        if ours["version"] != theirs["version"]:
            winner = _choose_newer_version(ours["version"], theirs["version"], path + ("version",))
            return ours if winner == ours["version"] else theirs

    if isinstance(base, dict) and isinstance(ours, dict) and isinstance(theirs, dict):
        result: dict[str, Any] = {}
        for key in sorted(set(base) | set(ours) | set(theirs)):
            b, o, t = base.get(key, MISSING), ours.get(key, MISSING), theirs.get(key, MISSING)
            if o is MISSING or t is MISSING:
                if o is MISSING and t is MISSING:
                    continue
                present = t if o is MISSING else o
                previous = b
                if previous is MISSING:
                    result[key] = present
                elif present == previous:
                    continue
                else:
                    raise JsonMergeConflict(f"delete/change conflict at {'.'.join(path + (key,))}")
            else:
                b_value = None if b is MISSING else b
                result[key] = merge_json(b_value, o, t, path=path + (key,), manifest=manifest)
        return result

    if manifest and _is_dependency_path(path) and isinstance(ours, str) and isinstance(theirs, str):
        return _choose_newer_version(ours, theirs, path)

    raise JsonMergeConflict(f"semantic conflict at {'.'.join(path) or '<root>'}")


def read_stage_json(repo: Path, stage: int, filename: str) -> Any:
    raw = git(repo, "show", f":{stage}:{filename}", check=False)
    if not raw:
        raise ConsolidationError(f"cannot safely resolve {filename}: merge stage {stage} is missing")
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ConsolidationError(f"cannot safely resolve {filename}: stage {stage} is invalid JSON") from exc


@dataclass(frozen=True)
class PackageManager:
    name: str
    version: str | None
    lockfile: str

    @classmethod
    def from_repo(cls, repo: Path, lockfile: str) -> "PackageManager":
        package_path = repo / "package.json"
        if not package_path.exists():
            raise ConsolidationError(f"cannot refresh {lockfile}: package.json is missing")
        package = json.loads(package_path.read_text())
        pin = package.get("packageManager")
        if not pin:
            config_path = repo / ".github" / "dependency-consolidation.json"
            if config_path.exists():
                config = json.loads(config_path.read_text())
                pin = config.get("packageManager")
        if not isinstance(pin, str) or "@" not in pin:
            raise ConsolidationError(f"cannot refresh {lockfile}: package.json must pin the package manager (packageManager field)")
        name, version = pin.split("@", 1)
        version = version.split("+", 1)[0]
        if name not in LOCKFILES or lockfile not in LOCKFILES[name]:
            raise ConsolidationError(f"packageManager {name!r} does not own conflicting lockfile {lockfile}")
        if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version):
            raise ConsolidationError(f"unsupported package manager pin {pin!r}")
        return cls(name, version, lockfile)

    def refresh(self, repo: Path) -> None:
        assert self.version is not None
        self._ensure_pinned_tool(repo)
        if self.name == "npm":
            command = ["npm", "install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"]
        elif self.name == "pnpm":
            command = ["pnpm", "install", "--lockfile-only", "--ignore-scripts"]
        else:
            major = int(self.version.split(".", 1)[0])
            command = ["yarn", "install", "--ignore-scripts", "--non-interactive"] if major == 1 else ["yarn", "install", "--mode=skip-builds"]
        env = package_manager_env()
        env.update({"YARN_ENABLE_IMMUTABLE_INSTALLS": "false", "YARN_ENABLE_SCRIPTS": "false"})
        run(command, cwd=repo, env=env)

    def _ensure_pinned_tool(self, repo: Path) -> None:
        assert self.version is not None
        env = package_manager_env()
        if self.name == "npm":
            current = run(["npm", "--version"], cwd=repo, check=False, env=env).stdout.strip()
            if current != self.version:
                run(["npm", "install", "--global", "--ignore-scripts", f"npm@{self.version}"], cwd=repo, env=env)
            current = run(["npm", "--version"], cwd=repo, env=env).stdout.strip()
        elif self.name == "pnpm":
            if run(["corepack", "--version"], cwd=repo, check=False, env=env).returncode == 0:
                run(["corepack", "prepare", f"pnpm@{self.version}", "--activate"], cwd=repo, env=env)
            else:
                run(["npm", "install", "--global", "--ignore-scripts", f"pnpm@{self.version}"], cwd=repo, env=env)
            current = run(["pnpm", "--version"], cwd=repo, env=env).stdout.strip()
        else:
            if run(["corepack", "--version"], cwd=repo, check=False, env=env).returncode:
                raise ConsolidationError("Corepack is unavailable; refusing to use an unpinned Yarn")
            run(["corepack", "prepare", f"yarn@{self.version}", "--activate"], cwd=repo, env=env)
            current = run(["yarn", "--version"], cwd=repo, env=env).stdout.strip()
        if current != self.version:
            raise ConsolidationError(f"expected pinned {self.name}@{self.version}, found {current}")

    def validate_frozen(self, repo: Path) -> None:
        self._ensure_pinned_tool(repo)
        if self.name == "npm":
            command = ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"]
        elif self.name == "pnpm":
            command = ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts"]
        else:
            major = int(self.version.split(".", 1)[0])  # type: ignore[union-attr]
            command = ["yarn", "install", "--frozen-lockfile", "--ignore-scripts", "--non-interactive"] if major == 1 else ["yarn", "install", "--immutable", "--mode=skip-builds"]
        env = package_manager_env()
        env.update({"YARN_ENABLE_IMMUTABLE_INSTALLS": "true", "YARN_ENABLE_SCRIPTS": "false"})
        run(command, cwd=repo, env=env)


def _source_files(repo: Path, pull: dict[str, Any] | None, source_sha: str) -> set[str]:
    if pull is not None and isinstance(pull.get("sourceFiles"), list):
        return set(pull["sourceFiles"])
    if pull is not None:
        files = pull.get("files")
        if isinstance(files, list):
            return {f.get("path", "") for f in files if isinstance(f, dict)}
    base = git(repo, "merge-base", "HEAD", source_sha, check=False)
    if not base:
        return set()
    output = git(repo, "diff", "--name-only", f"{base}...{source_sha}", check=False)
    return {line for line in output.splitlines() if line}


def assert_safe_manager_inputs(paths: Iterable[str]) -> None:
    unsafe = []
    for filename in paths:
        normalized = filename.removeprefix("./")
        if normalized in EXECUTABLE_MANAGER_CONFIGS or normalized.startswith(".yarn/plugins/") or normalized.startswith(".yarn/releases/"):
            unsafe.append(filename)
    if unsafe:
        raise ConsolidationError(
            "refusing to execute package-manager code/config changed by selected PRs: "
            + ", ".join(sorted(unsafe))
        )


def deduplicate_identical_pnpm_entries(text: str) -> tuple[str, bool]:
    """Remove only byte-identical duplicate direct entries in packages/snapshots."""
    lines = text.splitlines(keepends=True)
    remove: set[int] = set()

    def entry_header(line: str) -> tuple[str, str, str] | None:
        if len(line) - len(line.lstrip()) != 2 or line.lstrip().startswith("#"):
            return None
        content = line.strip().rstrip("\r\n")
        quote: str | None = None
        colon = -1
        index = 0
        while index < len(content):
            char = content[index]
            if quote == "'":
                if char == "'":
                    if index + 1 < len(content) and content[index + 1] == "'":
                        index += 2
                        continue
                    quote = None
            elif quote == '"':
                if char == "\\":
                    index += 2
                    continue
                if char == '"':
                    quote = None
            elif char in ("'", '"'):
                quote = char
            elif char == ":" and (index + 1 == len(content) or content[index + 1].isspace()):
                colon = index
                break
            index += 1
        if colon <= 0:
            return None
        key = content[:colon].strip()
        remainder = content[colon + 1 :]
        # Package/snapshot keys are direct mappings whose values are either
        # indented blocks or inline values. Keep inline entries visible as
        # boundaries, but auto-remove only the exact empty-map form.
        if not key:
            return None
        return key, remainder.strip(), line.rstrip("\r\n")

    index = 0
    while index < len(lines):
        section = lines[index].strip()
        if len(lines[index]) - len(lines[index].lstrip()) == 0 and section in {"packages:", "snapshots:"}:
            section_end = index + 1
            while section_end < len(lines):
                current = lines[section_end]
                if current.strip() and len(current) - len(current.lstrip()) == 0:
                    break
                section_end += 1
            blocks: dict[str, tuple[int, int, str, str, bool]] = {}
            cursor = index + 1
            while cursor < section_end:
                line = lines[cursor]
                parsed_header = entry_header(line)
                if parsed_header is None:
                    cursor += 1
                    continue
                key, inline_value, header = parsed_header
                is_inline = bool(inline_value and not inline_value.startswith("#"))
                end = cursor + 1
                while end < section_end:
                    child = lines[end]
                    if entry_header(child) is not None:
                        break
                    end += 1
                block = "".join(lines[cursor + 1 : end])
                if key in blocks:
                    first_start, first_end, first_header, first_block, first_inline = blocks[key]
                    inline_empty_duplicate = (
                        is_inline
                        and first_inline
                        and inline_value == "{}"
                        and first_header == header
                        and block == first_block
                        and not block.strip()
                    )
                    block_duplicate = (
                        not is_inline
                        and not first_inline
                        and header == first_header
                        and block == first_block
                    )
                    if not (inline_empty_duplicate or block_duplicate):
                        raise ConsolidationError(f"pnpm {section[:-1]} entry {key!r} is duplicated with different content")
                    remove.update(range(cursor, end))
                else:
                    blocks[key] = (cursor, end, header, block, is_inline)
                cursor = end
            index = section_end
        else:
            index += 1
    if not remove:
        return text, False
    return "".join(line for number, line in enumerate(lines) if number not in remove), True


def npm_lock_versions(lock: dict[str, Any]) -> dict[str, tuple[int, int, int, int, str]]:
    result: dict[str, tuple[int, int, int, int, str]] = {}
    packages = lock.get("packages")
    if isinstance(packages, dict):
        for package, value in packages.items():
            version = value.get("version") if isinstance(value, dict) else None
            if version is None:
                continue
            key = _semver_key(version)
            if key is None:
                raise ConsolidationError(f"cannot compare unsupported npm lock version at packages.{package}: {version!r}")
            result[f"packages.{package}"] = key

    def walk_dependencies(dependencies: Any, prefix: str = "dependencies") -> None:
        if not isinstance(dependencies, dict):
            return
        for name, value in dependencies.items():
            if not isinstance(value, dict):
                raise ConsolidationError(f"cannot verify npm lock dependency {prefix}.{name}")
            version = value.get("version")
            if not isinstance(version, str):
                raise ConsolidationError(f"npm lock dependency {prefix}.{name} has no version")
            key = _semver_key(version)
            if key is None:
                raise ConsolidationError(f"cannot compare unsupported npm lock version at {prefix}.{name}: {version!r}")
            result[f"{prefix}.{name}"] = key
            walk_dependencies(value.get("dependencies"), f"{prefix}.{name}.dependencies")

    if not packages and isinstance(lock.get("dependencies"), dict):
        walk_dependencies(lock["dependencies"])
    if not result:
        raise ConsolidationError("npm lock has no fully parseable package version map")
    return result


def ensure_no_npm_lock_downgrade(before: str, after: str) -> None:
    try:
        old_versions = npm_lock_versions(json.loads(before))
        new_versions = npm_lock_versions(json.loads(after))
    except (json.JSONDecodeError, TypeError, AttributeError) as exc:
        raise ConsolidationError("cannot verify npm lock refresh preserved package versions") from exc
    missing = sorted(set(old_versions) - set(new_versions))
    if missing:
        raise ConsolidationError("pinned npm refresh would remove lock entries that cannot be proven obsolete: " + ", ".join(missing))
    lowered = [name for name, version in old_versions.items() if new_versions[name] < version]
    if lowered:
        raise ConsolidationError("pinned npm refresh would lower lockfile versions: " + ", ".join(sorted(lowered)))


def resolve_conflicts(repo: Path, source_sha: str, pull: dict[str, Any] | None = None) -> None:
    unresolved = git(repo, "diff", "--name-only", "--diff-filter=U").splitlines()
    if not unresolved:
        return
    lock_conflicts: list[str] = []
    resolved: list[str] = []
    source_files = _source_files(repo, pull, source_sha)
    if pull is not None and pull.get("baseRef"):
        branch_files = git(repo, "diff", "--name-only", f"{pull['baseRef']}...HEAD", check=False).splitlines()
        assert_safe_manager_inputs(set(source_files) | set(branch_files))
    elif pull is None:
        branch_files = git(repo, "diff", "--name-only", f"{source_sha}...HEAD", check=False).splitlines()
        assert_safe_manager_inputs(branch_files)
    for filename in unresolved:
        if filename == "package.json":
            base, ours, theirs = (read_stage_json(repo, stage, filename) for stage in (1, 2, 3))
            merged = merge_json(base, ours, theirs, path=(), manifest=True)
            (repo / filename).write_text(json.dumps(merged, indent=2) + "\n")
            resolved.append(filename)
        elif filename in {"package-lock.json", "npm-shrinkwrap.json"}:
            base, ours, theirs = (read_stage_json(repo, stage, filename) for stage in (1, 2, 3))
            merged = merge_json(base, ours, theirs, path=(), manifest=False)
            (repo / filename).write_text(json.dumps(merged, indent=2) + "\n")
            resolved.append(filename)
            lock_conflicts.append(filename)
        elif filename in {"pnpm-lock.yaml", "yarn.lock"}:
            # Do not choose one side of a textual lock conflict: that can silently
            # drop a security-only transitive update from the other side.
            raise ConsolidationError(f"semantic lockfile conflict in {filename}; no safe structural merge is available")
        else:
            raise ConsolidationError(f"unresolved semantic conflict in {filename}; no automatic resolution is defined")

    refresh_files = set(lock_conflicts)
    if "package.json" in resolved and not refresh_files and (repo / "package-lock.json").exists():
        refresh_files = {"package-lock.json"}
    for filename in sorted(refresh_files):
        manager = PackageManager.from_repo(repo, filename)
        before = (repo / filename).read_text()
        manager.refresh(repo)
        if filename in {"package-lock.json", "npm-shrinkwrap.json"}:
            try:
                ensure_no_npm_lock_downgrade(before, (repo / filename).read_text())
            except ConsolidationError:
                (repo / filename).write_text(before)
                raise
    git(repo, "add", "--", *sorted(set(resolved) | refresh_files))
    remaining = git(repo, "diff", "--name-only", "--diff-filter=U", check=False)
    if remaining:
        raise ConsolidationError(f"unresolved paths remain: {remaining.replace(chr(10), ', ')}")


def eligible_pr_details(repo: str, number: int) -> dict[str, Any]:
    proc = run([
        "gh", "pr", "view", str(number), "--repo", repo,
        "--json", "number,title,url,author,headRefName,headRefOid,baseRefName,baseRefOid,isDraft,state,headRepository",
    ], cwd=Path.cwd())
    return json.loads(proc.stdout)


def merge_source_commit(repo: Path, source_sha: str, number: int, title: str, pull: dict[str, Any] | None = None) -> str:
    if run(["git", "merge-base", "--is-ancestor", source_sha, "HEAD"], cwd=repo, check=False).returncode == 0:
        return "already present"
    safe_title = title.replace("\n", " ")
    result = run(["git", "merge", "--no-edit", "--no-ff", "-m", f"chore(deps): include #{number} {safe_title}", source_sha], cwd=repo, check=False)
    if result.returncode:
        try:
            resolve_conflicts(repo, source_sha, pull)
            git(repo, "commit", "--no-edit")
        except ConsolidationError:
            git(repo, "merge", "--abort", check=False)
            raise
    return "merged"


class Consolidator:
    def __init__(self, repo_dir: Path, repo_name: str, base_name: str, selection: set[int] | None):
        self.repo_dir = repo_dir
        self.repo_name = repo_name
        self.base_name = base_name
        self.selection = selection
        self.base_ref = f"refs/remotes/origin/{base_name}"
        self.branch_ref = f"refs/remotes/origin/{BRANCH}"
        self.base_sha = ""
        self.pulls: list[dict[str, Any]] = []

    def _fetch_ref(self, source: str, destination: str) -> str:
        git(self.repo_dir, "fetch", "--no-tags", "origin", f"{source}:{destination}")
        return git(self.repo_dir, "rev-parse", destination)

    def _fetch_and_start(self) -> str | None:
        self.base_sha = self._fetch_ref(f"refs/heads/{self.base_name}", self.base_ref)
        branch_exists = bool(git(self.repo_dir, "ls-remote", "--heads", "origin", f"refs/heads/{BRANCH}"))
        if branch_exists:
            old_sha = self._fetch_ref(f"refs/heads/{BRANCH}", self.branch_ref)
            git(self.repo_dir, "switch", "--create", BRANCH, self.branch_ref)
            if run(["git", "merge-base", "--is-ancestor", self.base_ref, "HEAD"], cwd=self.repo_dir, check=False).returncode:
                result = run(["git", "merge", "--no-edit", "--no-ff", self.base_ref], cwd=self.repo_dir, check=False)
                if result.returncode:
                    try:
                        resolve_conflicts(self.repo_dir, self.base_sha)
                        git(self.repo_dir, "commit", "--no-edit")
                    except ConsolidationError:
                        git(self.repo_dir, "merge", "--abort", check=False)
                        raise
            return old_sha
        git(self.repo_dir, "switch", "--create", BRANCH, self.base_ref)
        return None

    def _collect(self) -> None:
        fields = "number,title,url,author,headRefName,headRefOid,baseRefName,baseRefOid,isDraft,headRepository"
        proc = run(["gh", "pr", "list", "--repo", self.repo_name, "--state", "open", "--limit", "1000", "--json", fields], cwd=self.repo_dir)
        pulls = json.loads(proc.stdout)
        self.pulls = eligible_pulls(pulls, repo=self.repo_name, base=self.base_name, selection=self.selection)

    def _merge_pull(self, pull: dict[str, Any]) -> str:
        number = int(pull["number"])
        current = eligible_pr_details(self.repo_name, number)
        if current["headRefOid"] != pull["headRefOid"] or current["baseRefName"] != self.base_name or current["state"] != "OPEN" or current["isDraft"]:
            raise ConsolidationError(f"PR #{number} changed eligibility or head; rerun from a fresh snapshot")
        if (current.get("headRepository") or {}).get("nameWithOwner") != self.repo_name:
            raise ConsolidationError(f"PR #{number} no longer has a same-repository head")
        ref = f"refs/remotes/origin/dependency-pr/{number}"
        fetched = self._fetch_ref(f"refs/pull/{number}/head", ref)
        if fetched != current["headRefOid"]:
            raise ConsolidationError(f"PR #{number} moved during fetch; rerun")
        pull = dict(pull)
        pull["baseRef"] = self.base_ref
        pull["sourceFiles"] = git(self.repo_dir, "diff", "--name-only", f"{self.base_ref}...{fetched}", check=False).splitlines()
        if run(["git", "merge-base", "--is-ancestor", fetched, "HEAD"], cwd=self.repo_dir, check=False).returncode == 0:
            return "already present"
        return merge_source_commit(self.repo_dir, fetched, number, str(pull["title"]), pull)

    def _recheck_sources(self) -> None:
        for pull in self.pulls:
            current = eligible_pr_details(self.repo_name, int(pull["number"]))
            if current["headRefOid"] != pull["headRefOid"] or current["baseRefName"] != self.base_name or current["state"] != "OPEN" or current["isDraft"]:
                raise ConsolidationError(f"PR #{pull['number']} changed before push; no branch was pushed. Rerun")
            if (current.get("headRepository") or {}).get("nameWithOwner") != self.repo_name:
                raise ConsolidationError(f"PR #{pull['number']} changed head repository before push; no branch was pushed")

    def _create_or_find_pr(self) -> str:
        fields = "number,url,headRefName,baseRefName,headRepository"
        proc = run(["gh", "pr", "list", "--repo", self.repo_name, "--state", "open", "--limit", "1000", "--json", fields], cwd=self.repo_dir)
        existing = [
            p for p in json.loads(proc.stdout)
            if p.get("headRefName") == BRANCH
            and p.get("baseRefName") == self.base_name
            and (p.get("headRepository") or {}).get("nameWithOwner") == self.repo_name
        ]
        if len(existing) > 1:
            raise ConsolidationError(f"multiple open PRs already use {BRANCH}; manual review required")
        if existing:
            return existing[0]["url"]
        body = [
            "## What",
            "Consolidates selected open Dependabot updates into one reviewable PR.",
            "",
            "## Included source PRs",
        ]
        body.extend(f"- #{p['number']}: {p['title']} ({p['url']})" for p in self.pulls)
        body += ["", "Source PRs remain open. This workflow does not close or merge them."]
        body_file = self.repo_dir / ".dependency-consolidation-pr-body.md"
        body_file.write_text("\n".join(body) + "\n")
        try:
            result = run(["gh", "pr", "create", "--repo", self.repo_name, "--base", self.base_name, "--head", BRANCH, "--title", "chore(deps): consolidate Dependabot updates", "--body-file", str(body_file)], cwd=self.repo_dir, check=False)
        finally:
            body_file.unlink(missing_ok=True)
        if result.returncode:
            raise ConsolidationError(
                "branch was pushed but PR creation failed. Enable GitHub Actions to create pull requests, "
                "or configure DEPENDABOT_CONSOLIDATION_TOKEN with contents:write and pull-requests:write; "
                f"details: {result.stderr.strip()}"
            )
        return result.stdout.strip()

    def execute(self) -> dict[str, Any]:
        if git(self.repo_dir, "status", "--porcelain", "--untracked-files=all"):
            raise ConsolidationError("checkout must be clean before consolidation")
        old_sha = self._fetch_and_start()
        self._collect()
        if not self.pulls:
            raise ConsolidationError("no eligible open Dependabot PRs matched this selection")
        results = [(pull, self._merge_pull(pull)) for pull in self.pulls]
        changed = git(self.repo_dir, "rev-parse", "HEAD") != (old_sha or self.base_sha)
        branch_has_delta = run(["git", "diff", "--quiet", self.base_ref, "HEAD", "--"], cwd=self.repo_dir, check=False).returncode == 1
        if changed and branch_has_delta:
            self._validate_node_lockfile()
            if git(self.repo_dir, "status", "--porcelain", "--untracked-files=no"):
                git(self.repo_dir, "add", "--update")
                git(self.repo_dir, "commit", "-m", "chore(deps): refresh consolidated lockfile")
            # Final drift guard: neither source heads nor default base may move unnoticed.
            self._recheck_sources()
            latest_base = self._fetch_ref(f"refs/heads/{self.base_name}", self.base_ref)
            if latest_base != self.base_sha:
                raise ConsolidationError(f"default branch moved from {self.base_sha} to {latest_base}; rerun against the new base")
            pushed = run(["git", "push", "origin", f"HEAD:refs/heads/{BRANCH}"], cwd=self.repo_dir, check=False)
            if pushed.returncode:
                raise ConsolidationError(
                    "safe non-force push was rejected; no force push was attempted. "
                    "The branch may have advanced concurrently or GitHub may require additional permissions: "
                    f"{pushed.stderr.strip()}"
                )
            pr_url = self._create_or_find_pr()
        elif branch_has_delta:
            # Retry PR creation if an earlier run pushed the branch but lacked
            # permission to create the PR. Never reset or replace that branch.
            pr_url = self._create_or_find_pr()
        else:
            pr_url = self._create_or_find_pr_if_exists()
        return {"repo": self.repo_name, "base": self.base_name, "source_prs": [{"number": p["number"], "url": p["url"], "result": status} for p, status in results], "branch": BRANCH, "branch_changed": changed, "pr_url": pr_url}

    def _create_or_find_pr_if_exists(self) -> str | None:
        proc = run(["gh", "pr", "list", "--repo", self.repo_name, "--state", "open", "--limit", "1000", "--json", "number,url,headRefName,baseRefName,headRepository"], cwd=self.repo_dir)
        existing = [
            p for p in json.loads(proc.stdout)
            if p.get("headRefName") == BRANCH
            and p.get("baseRefName") == self.base_name
            and (p.get("headRepository") or {}).get("nameWithOwner") == self.repo_name
        ]
        if len(existing) > 1:
            raise ConsolidationError(f"multiple open PRs already use {BRANCH}; manual review required")
        return existing[0]["url"] if existing else None

    def _validate_node_lockfile(self) -> None:
        lockfiles = [name for names in LOCKFILES.values() for name in names if (self.repo_dir / name).exists()]
        if not lockfiles:
            return
        if len(lockfiles) != 1:
            raise ConsolidationError(f"multiple Node lockfiles found: {', '.join(sorted(lockfiles))}; choose one manager before running")
        changed_files = git(self.repo_dir, "diff", "--name-only", f"{self.base_ref}...HEAD", check=False).splitlines()
        assert_safe_manager_inputs(changed_files)
        manager = PackageManager.from_repo(self.repo_dir, lockfiles[0])
        try:
            manager.validate_frozen(self.repo_dir)
        except ConsolidationError as initial_error:
            if manager.name != "pnpm":
                raise ConsolidationError(f"frozen {manager.name} lock validation failed; refusing an unproven lock refresh: {initial_error}") from initial_error
            lock_path = self.repo_dir / manager.lockfile
            before = lock_path.read_text()
            normalized, changed = deduplicate_identical_pnpm_entries(before)
            if not changed:
                raise ConsolidationError(f"frozen pnpm validation failed and no identical duplicate entries can be safely removed: {initial_error}") from initial_error
            lock_path.write_text(normalized)
            try:
                manager.validate_frozen(self.repo_dir)
            except ConsolidationError as repair_error:
                lock_path.write_text(before)
                raise ConsolidationError(f"pnpm lock remains invalid after removing only identical duplicate entries: {repair_error}") from initial_error
            git(self.repo_dir, "add", "--", manager.lockfile)


def main() -> int:
    repo_name = os.environ.get("GITHUB_REPOSITORY", "")
    if not repo_name or "/" not in repo_name:
        print("GITHUB_REPOSITORY must be OWNER/REPO", file=sys.stderr)
        return 2
    try:
        repo = json.loads(run(["gh", "repo", "view", repo_name, "--json", "nameWithOwner,defaultBranchRef"], cwd=Path.cwd()).stdout)
        if repo.get("nameWithOwner", "").casefold() != repo_name.casefold():
            raise ConsolidationError("GitHub repository identity does not match GITHUB_REPOSITORY")
        base = repo["defaultBranchRef"]["name"]
        selection = parse_selection(os.environ.get("SELECTED_PULL_REQUESTS"))
        run(["gh", "auth", "setup-git"], cwd=Path.cwd())
        git(Path.cwd(), "config", "user.name", "github-actions[bot]")
        git(Path.cwd(), "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com")
        result = Consolidator(Path.cwd(), repo_name, base, selection).execute()
        print(json.dumps(result, indent=2))
        return 0
    except (ConsolidationError, KeyError, ValueError, json.JSONDecodeError) as exc:
        print(f"dependency consolidation stopped safely: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
