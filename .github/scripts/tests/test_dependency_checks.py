import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("verify_dependency_checks", Path(__file__).resolve().parents[1] / "verify_dependency_checks.py")
checks = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(checks)


class HostedChecksTests(unittest.TestCase):
    def test_current_successful_head(self):
        self.assertEqual(checks.verify({"headRefOid": "expected", "statusCheckRollup": [{"name": "build", "conclusion": "SUCCESS"}]}, "expected"), 1)

    def test_changed_head_is_blocked(self):
        with self.assertRaisesRegex(ValueError, "head moved"):
            checks.verify({"headRefOid": "different"}, "expected")

    def test_missing_or_comment_only_or_skipped_coverage_is_blocked(self):
        for result in [[], [{"name": "CodeRabbit", "conclusion": "SUCCESS"}]]:
            with self.subTest(result=result), self.assertRaisesRegex(ValueError, "No meaningful"):
                checks.verify({"headRefOid": "expected", "statusCheckRollup": result}, "expected")

    def test_failed_or_pending_check_blocks_successful_build(self):
        for state in ["FAILURE", "IN_PROGRESS", "PENDING", "CANCELLED", "SKIPPED", "NEUTRAL"]:
            with self.subTest(state=state), self.assertRaisesRegex(ValueError, "incomplete or failed"):
                checks.verify({"headRefOid": "expected", "statusCheckRollup": [{"name": "build", "conclusion": "SUCCESS"}, {"name": "test", "conclusion": state}]}, "expected")
