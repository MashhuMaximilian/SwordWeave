from collections import defaultdict, deque
from xml.sax.saxutils import escape

from .adaptive_columns import AdaptiveColumns
from .folio_leaves import Leaves
from .reference_pages import ReferencePages, label_list, value
from .renderer import GROUPS, available_bu, markdown_html, number, ordinary_bu_spent


class CharacterFolio(AdaptiveColumns, Leaves, ReferencePages):
    def __init__(self, *args):
        super().__init__(*args)
        self.modules = set(self.options["modules"])
        self.has_front = "front" in self.modules
        self.has_guide = self.has_front and "guide" in self.modules
        self.pools = (
            (self.character.get("resources") or [])
            if self.character.get("viewerPermission") in ("OWNER", "EDITOR")
            else []
        )
        self.sw = self.right - self.left
        self.allies = [
            a
            for a in self.character.get("companions") or []
            if ("vehicles" if a.get("vehicle") else "companions") in self.modules
        ]
        self.hero = self.character.get("name") or "Character"
        self.facts = []
        self.practices = {row["practice"].lower(): row for row in self.stats["practices"]}
        ids = defaultdict(list)
        for r in self.rows:
            ids[str(r["source_id"])].append(r["ref"])
        for att, names in GROUPS:
            k = att.lower()
            self.stats["attributes"].setdefault(k, None)
            for p in names:
                row = self.practices.setdefault(p, {})
                mods = [
                    (" ".join(ids[str(m.get("primitiveId"))]) or "Other", m.get("bonus"))
                    for m in row.get("primitiveContributions") or []
                ]
                calc = value(row.get("slice")) + " " + att
                if row.get("pbContribution"):
                    calc += " + " + number(row["pbContribution"]) + " PB"
                calc += "".join(" " + value(v, True) + " " + ref for ref, v in mods)
                self.facts.append((p.title(), calc, value(row.get("total"), True), 0))
        self.byitem = defaultdict(list)
        self.combine = False
        self.chain = None
        for c in self.groups["capabilities"]:
            for key in c.get("refs", []):
                e = self.byid.get(key)
                if e:
                    p = next((r for r in self.groups["full_rules"] if r["ref"] in e["refs"]), None)
                    if p and not self.chain:
                        self.chain = (c, e, p)

    def attack_score(self, key):
        return ((self.character.get("pdfDerived") or {}).get("attackBonuses") or {}).get(key)

    def displayed_practice(self, row):
        return value(row.get("total"), True)

    def legend(self, x, y, w):
        xx = x + (111 if not self.landscape else 0)
        self.text("PRACTICES", xx, y + 1, 6.6, "Head")
        for i, t in enumerate(["Untrained", "Proficient", "Expertise"]):
            a = xx + 52 + 51 * i
            self.practice_mark(a, y + 4, "legend", i)
            self.text(t, a + 7, y, 8.2, "Body")
        self.text(
            "* Conditional    /    Key on p. 2" if self.has_guide else "* Conditional",
            xx + 209,
            y,
            8.2,
            "Body",
        )

    def lower(self, y):
        x = 36
        f = self.landscape
        self.text("REACTION", x, y + 1, 6.8, "Head")
        self.check(x + 46, y, "", "reaction", False, meaning="intent")
        if not f:
            self.text("Reset at Council", x + 61, y, 8.4, "Body")
        for dx, t, k, m in [
            (72 if f else 142, "SLOTS", "equippedSlotsUsed", "slotCapacity"),
            (167 if f else 278, "LOAD", "currentLoad", "carryCapacity"),
        ]:
            a = x + dx
            self.text(t, a, y, 6.9, "Head")
            self.pencil_value(a + 30, y - 3, 27, 12, k, self.stats[k])
            self.text("/ " + number(self.stats[m]), a + 59, y, 8.7, "Bold")
            if not f:
                self.text(label_list(self.sources[t.lower()], 43), a + 86, y, 7.2, "Head")
        if not self.has_guide:
            return
        self.text("At a glance    /    02", self.right - 1, y, 8.6, "Bold", 0.15, "right")
        self.jump(self.right - 90, y - 4, 90, 16, 2)

    def jump(self, x, y, w, h, pg):
        self.guide_links.append((self.page, (x + self.origin_x, y, x + self.origin_x + w, y + h), pg))

    def pool_boxes(self, x, y, w, h):
        resources = self.pools[:2]
        for i, r in enumerate(resources):
            step = (w + 6) / len(resources)
            a = x + i * step
            self.molding(a, y, step - 6, h, 0.96)
            label = r["name"] + (f"  +{len(self.pools) - 2} more" if i == 1 and len(self.pools) > 2 else "")
            self.text(self.one_line(label, step - 15, "Head", 7.0), a + 5, y + 4, 7, "Head")
            amount = str(r.get("amount", ""))
            cur, _, limit = amount.partition(" / ")
            if limit.isdigit() and cur.isdigit() and 0 < int(limit) < 10 and int(cur) <= int(limit):
                for j in range(int(limit)):
                    self.circle(
                        a + 8 + j * min(10, (step - 19) / int(limit)),
                        y + 19,
                        2.4,
                        0.15,
                        0.65,
                        0.16 if j < int(cur) else 1,
                    )
            else:
                self.text(self.one_line(amount, step - 16, "Body", 9.5), a + 5, y + 14, 9.5, "Body")

    def front_landscape(self, density):
        self.front_density = density
        self.begin("front / core", "At the table")
        c = self.character
        s = self.stats
        w = self.sw
        self.roles[-1]["density"] = density
        art = self.media(portrait=True)
        a = 36
        if art:
            self.paint_media(art, a, 82, 40, 40, "character_portrait", True, c.get("portraitFrame") or {})
            a += 48
        self.text(self.one_line(self.hero, self.right - a, "Display", 15), a, 81, 15, "Display")
        b = c.get("buBalance") or {}
        self.text(
            f"Level {c.get('level', '?')}    /    {ordinary_bu_spent(c)} of {b.get('progressionPool', '?')} BU    /    {available_bu(c)} free    /    Item BU {b.get('itemBuSpent', '?')}",
            a,
            101,
            8.3,
            "Head",
        )
        self.text(self.debt_text(), a, 113, 8.4, "Body")
        self.molding(36, 127, w, 43, 0.975)
        for i, (x, name, k) in enumerate(
            [(43, "VITALITY", "vitality"), (135, "REST CAP", "restCap"), (224, "DC", "dc"), (258, "PB", "pb")]
        ):
            self.text(name, x, 134, 6.9, "Head")
            self.text(number(s[k], k == "pb"), x, 149, 11.3, "Head")
            if i < 2:
                self.write(x + 29, 146, 49, 14, "current_" + k)
        self.text("MOVE   /   FT", 295, 134, 6.8, "Head")
        self.text(self.movement_text(("walk", "climb", "swim")), 295, 145, 7.3, "Body")
        self.text(self.movement_text(("burrow", "fly")), 295, 156, 7.3, "Body")
        self.rows_land()
        self.land_access()
        self.landscape_scaling(407, True)
        self.legend(41, 520, w)
        self.text("MOVE USED", 40, 532, 6.8, "Head")
        self.write(90, 529, 35, 11, "movement_used")
        self.text("Reset reaction at Council. Distances use the table’s scale.", 134, 531, 8.4, "Body")
        self.lower(552)
        self.end()
        self.begin("front / primitives", "Primitives")
        pending = self.quick(density)
        if "primitives" in self.modules:
            self.text("Open a P reference for its full rule.", 36, 554, 8.5, "Body")
        if self.has_guide:
            self.text("GUIDE    /    02", self.right, 554, 7.7, "Head", 0.1, "right")
            self.jump(self.right - 75, 548, 75, 15, 2)
        self.end()
        if self.has_guide:
            for i in range(2):
                self.begin("guide", "The character at a glance")
                self.c.doForm("Guide" + str(i))
                self.end()
        self.flow_continuations(
            self.make_queue(pending, True), "primitive continuation", "PRIMITIVES / CONTINUED", True
        )

    def draw_pages(self, density):
        self.front_density = density
        include = self.modules
        if self.has_front:
            (self.front_landscape if self.landscape else self.front_portrait)(density)
        if "compositions" in include or "inventory" in include:
            self.composition_pages()
        if "inventory" in include:
            self.equipment_pages()
        if "primitives" in include and not self.combine:
            self.reference(self.groups["full_rules"], "full authored rules", "PRIMITIVES   /   FULL RULES")
        if "identity" in include:
            self.supporting_section(
                self.groups["identity"], "identity and notes", "CONCEPT / STORY / ADVANCEMENT"
            )
        elif self.has_front:
            self.supporting_section(
                [
                    r
                    for r in self.groups["identity"]
                    if r["name"].startswith(("Resource /", "Ordinary damage /", "Reach /"))
                ],
                "play details",
                "OUTPUT / RESOURCES / REACH",
            )
        self.extras()
        if "totals" in include:
            self.pair(
                "math",
                "Totals and sources",
                "Check training, conditional bonuses and the numbers on the front.",
                self.calculations,
                self.numbers,
            )
        if self.allies:
            self.print_allies()
        if "advancement" in include:
            self.pair(
                "record",
                "Advancement and gear",
                "Record a change once and keep its source with it.",
                self.advancement,
                self.form(
                    "CHANGES TO THE BUILD",
                    [
                        (["New primitive or item", "Replaces"], 2),
                        (["Permissions gained or surrendered"], 3),
                        (["Changed totals and sources"], 3),
                        (["Agreement", "Effective from"], 1),
                    ],
                ),
            )
        if "workbench" in include:
            self.pair(
                "builder",
                "Build a new action",
                "Use this page for an idea worth keeping. An ordinary attempt can be spoken.",
                self.build,
                self.form(
                    "03    SET THE SCALE",
                    [
                        (["Targets and shape", "Placement"], 1),
                        (["Owned range", "Die and count", "Duration"], 1),
                        (["Timing", "Attack or save", "DC"], 1),
                        (["Outcome and resistance"], 2),
                        (["CV and Strain", "Cost and when it applies"], 2),
                        (["Upkeep and ending"], 1),
                        (["What changed at the table"], 2),
                    ],
                ),
            )
            self.workbench_runtime()
        if "recovery" in include:
            self.pair(
                "scene",
                "What carries forward",
                "Keep current conditions and recovery separate from permanent rules.",
                self.state,
                self.form(
                    "CONSEQUENCES AND RECOVERY",
                    [
                        (["Change and source", "Who is affected"], 2),
                        (["Recovery or release condition"], 2),
                        (["What remains at the next scene"], 2),
                        (["Pending decision", "When to check"], 2),
                    ],
                ),
            )
        if "journal" in include:
            self.pair(
                "travel",
                "Between scenes",
                "Record as much time as the journey needs.",
                self.journal,
                self.form(
                    "THE JOURNEY",
                    [
                        (["Where we began", "Where we stopped"], 1),
                        (["What changed the route"], 2),
                        (["People, promises and outstanding debts"], 3),
                        (["What the party learned"], 2),
                        (["Next time"], 2),
                    ],
                ),
            )

        if "cards" in include:
            self.cards()
        if not self.roles:
            self.opening(
                "empty",
                "No matching entries",
                "This character has no printable entries in the selected sections.",
            )
            self.plain(
                "Choose another section or select Complete character in the print dialog.",
                36,
                148,
                self.sw,
                11,
                14,
            )
            self.end()
        self.extras()
        if self.has_guide:
            self.finish_directory()

    def print_allies(self):
        # Resolve roster links after long companions have occupied their actual pages.
        original = self.character
        rosters = []
        per = 3 if self.landscape else 6
        if len(self.allies) > 1:
            for start in range(0, len(self.allies), per):
                self.opening(
                    "roster",
                    "Companions and vehicles",
                    "Mark the participants. Each number leads to its full sheet.",
                )
                rosters.append((start, self.page, self.panel, self.origin_x))
                self.c.doForm("Roster" + str(start))
                self.nav()
                self.end()
            self.extras()
        starts = []
        try:
            for ally in self.allies:
                starts.append(self.page + 1)
                before = len(self.roles)
                self.character = dict(original, companions=[ally])
                self.companion_pages()
                for r in self.roles[before:]:
                    r["vehicle"] = bool(ally.get("vehicle"))
        finally:
            self.character = original
        last = self.page
        for start, self.page, self.panel, self.origin_x in rosters:
            self.c.beginForm("Roster" + str(start), 0, 0, self.width, self.height)
            for i, a in enumerate(self.allies[start : start + per]):
                y = 139 + i * (128 if self.landscape else 105)
                self.molding(36, y, self.sw, 97, 0.983)
                img = self.media(dict(entity_kind="companion", source_id=a.get("portraitKey")), portrait=True)
                if img:
                    self.paint_media(
                        img, 45, y + 10, 65, 65, "guide_companion", True, a.get("portraitFrame") or {}
                    )
                x = 120 if img else 48
                self.text(
                    self.one_line(a["name"], self.right - x - 56, "FolioSerif", 15),
                    x,
                    y + 9,
                    15,
                    "FolioSerif",
                )
                pg = starts[start + i]
                self.tag(self.right - 42, y + 10, "%02d" % pg)
                self.jump(36, y, self.sw, 97, pg)
                details = [
                    a["size"].title(),
                    "Vitality " + value(a["vitality"]["max"]),
                    "PB " + value(a["proficiencyBonus"], True),
                ]
                if a.get("baseBudget") is not None:
                    details.append(value(a["baseBudget"]) + " BU")
                self.text("   /   ".join(details), x, y + 31, 8.5, "Head")
                self.check(x, y + 50, "Present", "participation", False, 8.6, meaning="intent")
                self.fields(x + 61, y + 48, self.right - x - 72, 39, ["Location", "Condition"])
            self.c.endForm()
        self.page = last
        self.panel = self.origin_x = 0

    def companion_section(self, pending, title, x, top, width, bottom, columns=1, empty=""):
        # Use a compact run-in title only if the ordinary companion columns overflow.
        if columns == 2 and pending and not any(k["continued"] for k in pending):
            w = (width - self.gap) / 2
            regions = [(x + j * (w + self.gap), top + 24, w, bottom) for j in range(2)]
            if self.flow_queue(deque(pending), regions, "companion_details", False):
                for item in pending:
                    record = item["record"]
                    body = record["body"].replace("\n\n", " · ")
                    text = (
                        "<b>"
                        + escape(record["name"])
                        + "</b>"
                        + ("   " + markdown_html(body) if body else "")
                    )
                    item["paragraph"] = self.paragraph_object(text, 9.2, 10.15)
        return super().companion_section(pending, title, x, top, width, bottom, columns, empty)

    def companion_records(self, companion):
        """Share identical authored paragraphs only within this individual copy."""
        base = super().companion_records(dict(companion, components=[], rules=[], concept=""))
        labels = {}
        for entry in companion["components"]:
            kind = "Equipment" if entry["kind"] == "item" else entry["kind"].title()
            title = kind + " / " + entry["name"]
            if entry["quantity"] > 1:
                title += f" x{entry['quantity']}"
            body = entry["description"]
            if body and body in labels:
                labels[body]["name"] += " · " + title
            else:
                record = {"name": title, "body": body}
                labels[body] = record
                base.append(record)
        for entry in companion["rules"]:
            name = entry["name"]
            if entry["quantity"] > 1:
                name += f" x{entry['quantity']}"
            if entry["mirrored"]:
                name += " / mirrored"
            if entry["source"]:
                name += " / " + entry["source"]
            body = entry["description"]
            if body and body in labels and not entry["mirrored"]:
                labels[body]["name"] += " · " + name
            else:
                record = {"name": name, "body": body}
                if not entry["mirrored"]:
                    labels[body] = record
                base.append(record)
        if companion["concept"]:
            base.append({"name": "Creature story", "body": companion["concept"]})
        return base
