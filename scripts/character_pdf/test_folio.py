"""Website folio checks using synthetic snapshots, without database access."""

import sys
import tempfile
import unittest
from pathlib import Path

from pypdf import PdfReader

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from character_pdf.renderer import render, validate_request
from character_pdf.test_renderer import character, companion


class FolioTests(unittest.TestCase):
    def export(self, source, modules, orientation="portrait"):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sheet.pdf"
            info = render(
                {
                    "character": source,
                    "options": {
                        "modules": modules,
                        "orientation": orientation,
                        "density": "compact",
                    },
                },
                path,
            )
            reader = PdfReader(str(path))
            self.assertEqual(len(reader.pages), info["pages"])
            text = " ".join(" ".join(page.extract_text().split()) for page in reader.pages)
            self.assertNotIn("SECRET MUST NEVER EXPORT", text)
            return info, text

    def test_module_validation(self):
        for modules in ([], ["unknown"], ["guide"], ["front", "front"]):
            with self.assertRaises(ValueError):
                validate_request({"character": character(), "options": {"modules": modules}})

    def test_reminders_are_distinct_from_owned_grants_in_both_orientations(self):
        source = character(2)
        source["primitiveLinks"] = [
            {"primitive": {"id": 41, "name": "A narrower action", "category": "VERB_TIER",
                           "mechanicalRule": {"family": "VERB_ACCESS", "bindings": {"tier": "Tier II"}}}},
            {"primitive": {"id": 42, "name": "My Verb Tier IV", "category": "VERB_TIER",
                           "narrativeRule": "Keep this prose exactly."}},
        ]
        for direction in ("portrait", "landscape"):
            info, text = self.export(source, ["front", "guide", "primitives"], direction)
            self.assertIn("VERB REMINDERS", text)
            self.assertIn("A narrower action VERB II", text)
            self.assertIn("Keep this prose exactly.", text)
            self.assertIn("No condition shown = none recorded.", text)
            self.assertEqual([r["permission"]["value"] for r in info["primitive_records"]], ["II", ""])
            guide = [t["text"] for t in info["text_boxes"] if t["page"] == 2]
            self.assertIn("P01", guide)
            self.assertNotIn("P02", guide)
            self.assertNotIn("Times-Roman", {t["font"] for t in info["text_boxes"]})

    def test_repeated_tiers_keep_clickable_references(self):
        source = character(2)
        source["primitiveLinks"] = [
            {"primitive": {"id": i, "name": f"Scope {i}", "category": "VERB_TIER",
                           "mechanicalRule": {"family": "VERB_ACCESS", "bindings": {"tier": level}}}}
            for i, level in enumerate(("II", "II", "III", "III", "III", "III"), 1)
        ]
        for direction in ("portrait", "landscape"):
            with self.subTest(direction=direction), tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "sheet.pdf"
                info = render({"character": source, "options": {
                    "modules": ["front", "guide", "primitives"], "orientation": direction,
                }}, path)
                reader = PdfReader(str(path))
                page = reader.pages[1]
                marks = {t["text"]: t["box"] for t in info["text_boxes"] if t["page"] == 2}
                for label in ("P01 P02", "P03 P04 +2"):
                    left, top, right, bottom = marks[label]
                    y = float(page.mediabox.height) - (top + bottom) / 2
                    links = []
                    for annotation in page.get("/Annots", []):
                        link = annotation.get_object()
                        x0, y0, x1, y1 = link["/Rect"]
                        if left < (x0 + x1) / 2 < right and y0 < y < y1 and "/Dest" in link:
                            links.append((float(x0), link["/Dest"][0].idnum))
                    targets = []
                    for ref in label.split():
                        if ref.startswith("P"):
                            dest = next(r["page"] for r in info["rule_placements"]
                                        if r["area"] == "full authored rules" and r["ref"] == ref)
                            targets.append(reader.pages[dest - 1].indirect_reference.idnum)
                    self.assertEqual([dest for _, dest in sorted(links)], targets)

    def test_portrait_guide_and_isolated_vehicle(self):
        ship = dict(companion("Ferry"), vehicle=True)
        ship["rules"].append(dict(ship["rules"][0], name="Second permission"))
        source = dict(character(3), companions=[companion("Badger"), ship])
        _, text = self.export(source, ["front", "guide", "vehicles"])
        for phrase in (
            "The character at a glance",
            "Vehicle of",
            "Ferry",
            "Scouting Stride",
            "Second permission",
        ):
            self.assertIn(phrase, text)
        self.assertEqual(text.count("Use on unmarked ground."), 1)
        self.assertNotIn("Badger", text)
        self.assertNotIn("Player-visible note", text)

    def test_long_folded_rules_continue_without_the_front(self):
        info, text = self.export(character(3, long_rule=True), ["primitives"], "landscape")
        self.assertGreater(info["pages"], 1)
        for word in ("paragraphword0", "paragraphword2999", "Owned rule 2"):
            self.assertIn(word, text)
        self.assertNotIn("The character at a glance", text)

    def test_short_inventory_uses_adaptive_cards(self):
        source = character()
        source["itemLinks"] = [
            {"item": {"id": str(i), "name": f"Gauge {i:02}", "description": f"Mark {i:02}"}}
            for i in range(22)
        ]
        for orientation in ("portrait", "landscape"):
            info, text = self.export(source, ["inventory"], orientation)
            self.assertLessEqual(info["pages"], 4)
            for i in range(22):
                self.assertGreaterEqual(text.count(f"Gauge {i:02}"), 2)
