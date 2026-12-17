"""Pencil editions of the native modular Aegis sheets. No player snapshot."""

import re

from character_pdf.folio import CharacterFolio
from character_pdf.reference_pages import measure
from character_pdf.renderer import MODULES


class BlankFolio(CharacterFolio):
    def __init__(self, options, output, supporting=False):
        # The front is deliberately usable alone. The repeatable folio pairs
        # hand-written equivalents of the records with the native worksheets.
        modules = list(MODULES[2:]) if supporting else ["front"]
        super().__init__({
            "id": "blank-template",
            "name": "_______________________",
            "concept": "___________________________",
            "primitiveLinks": [],
            "pdfDerived": {},
            "buBalance": {},
        }, dict(options, modules=modules, workbench=supporting), output)
        self.supporting = supporting

    def attribute_value(self, name, x, y, radius, size, stats=None):
        w = (radius - 3) * 1.25
        self.write(x - w / 2, y - 2, w, 8, "attribute_" + name.lower())

    def value(self, value, x, y, size, role):
        self.write(x - 3, y, 23, 14, role)

    def displayed_practice(self, row):
        return "_____"

    def attack_score(self, key):
        return "___"

    def pencil_value(self, x, y, width, height, role, value):
        self.write(x, y, width, height, role)

    def movement_text(self, keys):
        labels = dict(walk="Walk", climb="Climb", swim="Swim", burrow="Burrow", fly="Flight")
        return "   ".join(labels[k] + " ___" for k in keys)

    def debt_text(self):
        return "Debt   ____ used   /   ____ available   /   ____ max"

    def text(self, value, x, y, size=8, font="Label", g=0.05, align="left"):
        # Reserve real write-in space in the same positions as the filled front.
        if value == "No domain recorded":
            for j in range(3 if self.landscape else 8):
                self.write(x, y + j * 16, self.right - x - 11 if self.landscape else 141, 13, "domain")
            return
        if value == self.hero and y < 100:
            self.text("NAME", x, y + 6, 6.7, "Head")
            self.write(x + 33, y + 2, (self.right if self.landscape else 296) - x - 33, 15, "name")
            return
        if isinstance(value, str) and value.startswith("Level ?"):
            value = "Level ____     /     ____ of ____ BU     /     ____ free     /     Item BU ____"
        elif value == "? / ?":
            value = "____ / ____"
        elif value == "?":
            value = "___"
        elif value.strip() == "/":
            value = "/  ____"
        if "___" in value:
            # Use the same light pencil rules as the native writing controls.
            width = measure(value, font, size)
            a = x - (width if align == "right" else width / 2 if align == "center" else 0)
            for part in re.split(r"(_{3,})", value):
                length = measure(part, font, size)
                if part.startswith("___"):
                    self.write(a, y - 2, length, size + 3, "pencil")
                elif part.strip():
                    super().text(part, a, y, size, font, g)
                a += length
            return
        return super().text(value, x, y, size, font, g, align)

    def plain(self, text, x, y, width, *args, **kwargs):
        if text == self.character["concept"]:
            if kwargs.get("draw", args[2] if len(args) > 2 else True):
                self.text("CONCEPT", x, y + 6, 6.7, "Head")
                self.write(x + 43, y + 1, width - 43, 15, "concept")
            return 15
        return super().plain(text, x, y, width, *args, **kwargs)

    def quick(self, density, measure_only=False):
        if measure_only:
            return 0
        fold = self.landscape
        dense = density == "compact"
        x, y = (36, 82) if fold else (207, 267)
        w = self.right - x
        if not fold:
            self.owned(36, y, 161, 408)
        self.titlebar(x, y, w, "PRIMITIVES", "Use P numbers from the full rules. Mark conditional sources.")
        count = 2 if dense or fold else 1
        rows = (8 if dense else 6) if fold else (7 if dense else 5)
        step = ((457 if fold else 397) - 87) / rows
        col = (w + 10) / count
        for i in range(count):
            a = x + i * col
            for j in range(rows):
                v = y + 22 + j * step
                self.molding(a, v, col - 10, step - 4, 0.991)
                self.text("P", a + 8, v + 6, 7.3, "Head")
                self.write(a + 16, v + 2, 20, 13, "primitive_ref")
                self.write(a + 43, v + 2, col - 62, 13, "primitive_name")
                lines = 1 if step < 48 else 2
                for n in range(lines):
                    self.write(a + 9, v + 19 + n * (step - 27) / lines, col - 28,
                               (step - 27) / lines - 1, "quick_rule")
        top = y + rows * step + 26
        self.titlebar(x, top, w, "CONDITIONS AND RESOURCES", "Trigger, current value and recovery")
        for j in range(3):
            self.write(x + 2, top + 20 + j * 16, w - 4, 13, "conditions_and_resources")
        return []

    def nav(self):
        y = self.height - 41
        self.line(36, y - 6, self.right, y - 6, 0.58, 0.45)
        self.text("CHARACTER", 37, y, 7, "Head")
        self.write(91, y - 4, self.sw - 159, 13, "character")
        self.text("COPY", self.right - 58, y, 7, "Head")
        self.write(self.right - 34, y - 4, 33, 13, "copy_number")

    def advancement(self, x, y, w, h):
        self.form("CHARACTER BUDGET", [
            (["Level", "Pool", "Spent", "Free"], 1),
            (["Debt used", "Available", "Maximum"], 1),
            (["Acquisition", "Source", "BU change"], 2),
        ])(x, y, w, h * 0.49)
        self.form("EXTERNAL BU", [
            (["Items", "Companions", "Vehicles", "Other"], 1),
            (["External total", "Side total", "Independent actors"], 1),
        ], "Include agreed contributions. Count each participating copy and its gear once. "
           "Add External BU to primary base BU. A crewed vehicle adds no independent turn.")(x, y + h * 0.52, w, h * 0.48)

    def draw_pages(self, density):
        if not self.supporting:
            self.front_density = density
            (self.front_landscape if self.landscape else self.front_portrait)(density)
            return
        self.pair(
            "blank rules", "Primitive rules",
            "Keep the same P number wherever the purchase appears. Include the bound subject and tier.",
            *[self.form("PRIMITIVE   /   " + s, [
                (["P ref and name", "Category and tier"], 1),
                (["BU and quantity", "Source or pin"], 1),
                (["Exact rule and scope"], 4),
                (["Condition or trigger", "How it ends"], 2),
                (["What it looks like at the table"], 2),
            ]) for s in ("A", "B")],
        )
        self.pair("blank compositions", "Capabilities and effects",
                  "Reuse the P numbers you already own. Recording a combination spends no extra BU.",
                  self.form("CAPABILITY", [
                      (["C ref and name", "Source"], 1), (["Intent and outcome"], 3),
                      (["Primitives", "Effects and items"], 2), (["Timing and resolution"], 2),
                      (["Cost, trigger and ending"], 2),
                  ]), self.form("EFFECT", [
                      (["E ref and name", "Used by"], 1), (["Required P refs", "Other effects"], 2),
                      (["Target, scope and delivery"], 2), (["What changes"], 3), (["Upkeep and release"], 2),
                  ]))
        self.pair("blank items", "Inventory and item rules",
                  "Keep Item BU separate. Carry a copy of the exact item rules for each distinct version.",
                  self.form("INVENTORY", [
                      (["I ref and item", "Count and state", "Load and slots", "Item BU"], 8),
                      (["Load used and maximum", "Slots used and maximum"], 1),
                  ]), self.form("ITEM CARD", [
                      (["I ref and name", "Holder", "Item BU"], 1),
                      (["Bound P, C or E references"], 2), (["What the item does"], 4),
                      (["Use, charges or wear", "Repair or recharge"], 2),
                  ]))
        self.pair("blank story", "Story and heritage",
                  "Record what matters in play. Link inherited rules to their existing P references.",
                  self.form("IDENTITY", [
                      (["Name and concept"], 2), (["Origin and heritage"], 3), (["Upbringing"], 3),
                      (["Sources and references"], 2),
                  ]), self.form("CHARACTER STORY", [
                      (["What happened before"], 4), (["Relationships and commitments"], 2),
                      (["Weaknesses and drawbacks"], 2), (["What happens next"], 2),
                  ]))
        self.pair("blank totals", "Totals and sources",
                  "Use one line per total. Mark conditional modifiers and the situations that activate them.",
                  self.form("ATTRIBUTES, PRACTICES AND SAVES", [
                      (["Stat or practice", "Base and PB", "Other sources", "Total"], 10),
                  ]), self.form("ATTACKS AND DEFENSES", [
                      (["Attack and check", "Die source", "Dice per hit"], 3),
                      (["Defense", "Scope and source"], 3), (["Movement, limits and other totals"], 3),
                  ], "Ordinary damage uses current PB in dice per eligible hit. Keep explicit exceptions."))
        self.pair("blank ally", "Companion or vehicle",
                  "Use a separate sheet for each copy. Include its own gear and record who acts.",
                  self.form("IDENTITY AND OPERATION", [
                      (["Name and type", "Bestiary source"], 1),
                      (["Base BU", "Item BU", "PB", "DC"], 1),
                      (["Independent or crewed", "Operator or crew"], 2),
                      (["Movement and operating limits"], 2), (["Permissions and actions"], 3),
                  ]), self.form("PLAY RECORD", [
                      (["Vitality and maximum", "Rest remaining"], 1),
                      (["Action and timing", "Check and output"], 3),
                      (["Active consequences and recovery"], 3), (["Field notes"], 3),
                  ]))
        self.pair("blank resources", "Resources and rulings",
                  "Optional. Use one tracker for each distinct resource and its own recovery rule.",
                  self.form("CUSTOM RESOURCE", [
                      (["Name", "Current", "Maximum"], 1),
                      (["What spends it", "How it returns"], 2),
                      (["Scene", "Change", "New total"], 6),
                  ]), self.form("TABLE AGREEMENTS", [
                      (["Ruler and units", "What applies here"], 2), (["Agreed exception and reason"], 3),
                      (["Source and scope"], 2), (["Review or expiry"], 2),
                  ]))
        # Share the exact native worksheet sequence with the full website preset.
        self.modules = set(MODULES[9:])
        super().draw_pages(density)
