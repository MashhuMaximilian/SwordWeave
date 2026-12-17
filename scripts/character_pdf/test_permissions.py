"""Use pinned grants and real conditions, never a guess from a title or a price."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from character_pdf.renderer import primitive_records, supporting_records


def describe(category, rule, *, mirrored=False, **fields):
    p = dict({"name": "Unfamiliar rule", "category": category, "mechanicalRule": rule}, **fields)
    sheet = {"primitiveLinks": [{"primitive": p, "isMirrored": mirrored}]}
    row, = primitive_records(sheet, modular=True)
    record, = supporting_records(sheet, [row], modular=True)["full_rules"]
    return row["permission"], record


class PermissionTests(unittest.TestCase):
    def test_only_the_purchase_marks_a_verb(self):
        source = {"family": "VERB_ACCESS", "bindings": {"tier": "Tier III"}}
        info, rule = describe("VERB_TIER", source, name="Verb Access Tier III")
        self.assertEqual(info["value"], "III")
        self.assertEqual(rule["identifier"], "VERB III")
        self.assertTrue(rule["label_only"])
        self.assertIn("bounded causal chains", rule["body"])
        for kwargs in ({"mirrored": True}, {"mechanicalOutputText": "Grant [Tier I] verb access."}):
            self.assertFalse(describe("VERB_TIER", source, **kwargs)[0]["value"])
        for fields in ({"recipient": "TARGET"}, {"operation": "revoke"}, {"conditionText": "At dawn"}):
            self.assertFalse(describe("VERB_TIER", {**source, **fields})[0]["value"])

    def test_category_name_and_cost_are_not_permissions(self):
        for cat, name in (("DOMAIN", "Domain of Rain"), ("VERB_TIER", "Verb IV"),
                          ("STRUCTURAL", "Structure Tier IV"), ("RANGE", "Far Range"),
                          ("INTENSITY_DICE", "Dice d20")):
            info, _ = describe(cat, {"family": "DESCRIPTIVE"}, name=name, costTier="Tier 4", buCost=16)
            self.assertFalse(info["value"])
            self.assertFalse(info["label"])

    def test_bound_subject_survives_without_expanding_the_scope(self):
        source = {"family": "DOMAIN_ACCESS", "bindings": {"domain": "salt water", "tier": 1}}
        info, rule = describe("DOMAIN", source)
        self.assertEqual(info["label"], "DOMAIN I / Salt water")
        self.assertIn("purchased scope", rule["body"])
        info, rule = describe("DOMAIN", source, narrativeRule="Only the water in this bottle.")
        self.assertEqual(info["additions"], [])
        self.assertIn("Only the water in this bottle.", rule["body"])
        self.assertFalse(describe("DOMAIN", {"family": "DOMAIN_ACCESS", "bindings": {"domain": None}})[0]["label"])

    def test_range_structure_and_output_require_evidence(self):
        self.assertEqual(describe("STRUCTURAL", {"family":"STRUCTURE", "bindings":{"tier":"II"}})[0]["label"],
                         "STRUCTURE II")
        self.assertEqual(describe("RANGE", {"family":"RANGE", "bindings":{"range":"Very Far (120 ft)"}})[0]["value"],
                         "Very Far")
        self.assertEqual(describe("INTENSITY_DICE", {"family":"DICE", "bindings":{"dice":"1d8"}},
                                  ordinaryDie="d8")[0]["value"], "d8")
        self.assertFalse(describe("INTENSITY_DICE", {"family":"DICE", "bindings":{"dice":"1d8"}},
                                  ordinaryDie=None)[0]["value"])
        info, rule = describe("INTENSITY_DICE", {"family":"GENERIC","operation":"add","value":"1d8"},
                              mechanicalOutputText="Add +1d8 to Action.Damage.")
        self.assertEqual(info["label"], "DICE / d8 modifier")
        self.assertFalse(info["value"])
        self.assertIn("Check die access separately", rule["body"])

    def test_missing_and_explicit_conditions_stay_distinct(self):
        for value in (None, "", "   "):
            info, _ = describe("OTHER", {"conditionText": value})
            self.assertEqual(info["status"], "No condition recorded")
        info, _ = describe("OTHER", {"conditionText": "Unrestricted"})
        self.assertEqual(info["status"], "Unrestricted")
        info, rule = describe("OTHER", {"conditionText":"While braced"}, mechanicalOutputText="While braced, add 1.")
        self.assertEqual(info["status"], "Conditional")
        self.assertEqual(rule["body"].count("While braced"), 1)
        info, rule = describe("OTHER", {"conditionText":"Always"},
                              hardModifiers=[{"condition":{"kind":"narrative", "text":"When wet"}}])
        self.assertEqual(info["status"], "Conditional")
        self.assertIn("Trigger / When wet", rule["body"])
        info, rule = describe("OTHER", {}, hardModifiers=[{"condition":{"kind":"custom"}}])
        self.assertIn("Trigger not recorded", rule["body"])

    def test_no_modular_metadata_on_legacy_exports(self):
        old = primitive_records({"primitiveLinks": [{"primitive": {"name": "Rule"}}]})
        self.assertNotIn("permission", old[0])

    def test_older_dice_bindings_without_text(self):
        bound = {"family": "DICE", "bindings": {"dice": "1d8"}}
        self.assertEqual(describe("INTENSITY_DICE", bound)[0]["value"], "d8")
        for extra in ({"ordinaryDie": None}, {"ordinaryDie": "d4"}, {"mirrored": True},
                      {"mechanicalOutputText": "Unlock [d6] damage or healing output."}):
            self.assertFalse(describe("INTENSITY_DICE", bound, **extra)[0]["value"])

    def test_conflicts_and_multiple_conditions_do_not_light_up_the_guide(self):
        bound = {"family": "VERB_ACCESS", "bindings": {"tier": "III"}}
        info, _ = describe("VERB_TIER", bound, bindings={"tier": "I"})
        self.assertFalse(info["value"])
        self.assertEqual(info["label"], "CHECK SCOPE")
        info, rule = describe("VERB_TIER", dict(bound, conditionText="While moored"),
                              pdfConditionLabels=["While moored", "During daylight"])
        self.assertFalse(info["value"])
        self.assertEqual(info["status"], "Conditional")
        for trigger in ("While moored", "During daylight"):
            self.assertEqual(rule["body"].count(trigger), 1)
        info, _ = describe("VERB_TIER", dict(bound, text="Only at dawn."))
        self.assertFalse(info["value"])
        info, _ = describe("STRUCTURAL", {"family": "STRUCTURE", "bindings": {"tier": "I", "structure": "II"}})
        self.assertFalse(info["label"])
