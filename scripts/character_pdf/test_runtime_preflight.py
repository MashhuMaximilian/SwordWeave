"""A continued reference must survive headings and still fail on lost content."""
from pathlib import Path
import runpy
import unittest


verify_rule_text = runpy.run_path(
    str(Path(__file__).resolve().parents[1] / "verify-character-pdf-runtime.py")
)["verify_rule_text"]


class ContinuedRuleTests(unittest.TestCase):
    def setUp(self):
        identity = {"ref": "P01", "name": "The ferry charter"}
        text = "Mark the water. Return at noon."
        self.manifest = {
            "primitive_records": [{**identity, "rule": text}],
            "source_records": {"full_rules": [{**identity, "body": text}]},
            "rule_segments": [
                {**identity, "area": "full authored rules", "page": 1, "text": "Mark the water."},
                {**identity, "area": "full authored rules", "page": 2, "text": "Return at noon."},
            ],
        }
        self.pages = ["P01 / The ferry charter\nMark the water.", "Sheet 02\nP01 / continued\nReturn at noon."]

    def test_continuation_heading_is_not_part_of_the_rule(self):
        verify_rule_text(self.manifest, self.pages)

    def test_fragment_absent_from_its_page(self):
        self.pages[1] = "Sheet 02\nP01 / continued"
        with self.assertRaisesRegex(AssertionError, "missing painted fragment"):
            verify_rule_text(self.manifest, self.pages)

    def test_missing_continuation_cannot_hide_behind_complete_front_entry(self):
        self.manifest["rule_segments"].pop()
        self.pages[1] = "Mark the water. Return at noon."
        self.manifest["rule_segments"].append({
            "ref": "P01", "name": "The ferry charter", "area": "primitive_rules",
            "page": 2, "text": self.pages[1],
        })
        with self.assertRaisesRegex(AssertionError, "missing full rule"):
            verify_rule_text(self.manifest, self.pages)

    def test_primitive_cannot_borrow_the_end_of_another_rule(self):
        self.manifest["source_records"]["full_rules"].clear()
        self.manifest["rule_segments"][1]["ref"] = "P02"
        with self.assertRaisesRegex(AssertionError, "missing primitive"):
            verify_rule_text(self.manifest, self.pages)
