#!/usr/bin/env python3
"""Require hosted validation on the exact consolidated PR head."""
import argparse
import json
import sys

IGNORED = {"coderabbit", "vercel preview comments", ".github/dependabot.yml"}


def verify(payload, expected):
    if payload.get("headRefOid") != expected:
        raise ValueError("PR head moved while checks were running; rerun validation")
    meaningful = []
    for check in payload.get("statusCheckRollup") or []:
        name = check.get("name", check.get("context", "")).casefold()
        if name in IGNORED:
            continue
        state = check.get("conclusion") or check.get("state") or check.get("status")
        if state in {"SKIPPED", "NEUTRAL"}:
            raise ValueError(f"Hosted validation is incomplete or failed: {name}: {state}; missing coverage")
        meaningful.append(check)
        if state != "SUCCESS":
            raise ValueError(f"Hosted validation is incomplete or failed: {name}: {state}")
    if not meaningful:
        raise ValueError("No meaningful hosted validation ran; skipped checks and comment bots do not establish coverage")
    return len(meaningful)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--expected-head", required=True)
    args = parser.parse_args()
    try:
        count = verify(json.load(sys.stdin), args.expected_head)
    except (ValueError, TypeError) as exc:
        raise SystemExit(str(exc))
    print(f"{count} hosted validation checks passed on the expected PR head")
