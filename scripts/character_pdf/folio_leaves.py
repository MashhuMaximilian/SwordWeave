from collections import defaultdict

from .permissions import VERBS
from .reference_pages import label_list, value
from .renderer import (
    GROUPS,
    available_bu,
    number,
    ordinary_bu_spent,
    training_level,
)


class Leaves:
    def folio_title(self, title, sub):
        x = 36
        w = self.sw
        size = 18 if self.landscape else 22
        self.text(title, x + 1, 83, size, "FolioSerif")
        self.text(self.one_line(sub, w - 51, "Body", 9.6), x + 2, 109, 9.6, "Body", 0.2)
        self.seal(self.right - 18, 100, 15)
        self.text("%02d" % self.page, self.right - 18, 96, 9, "Head", 0.1, "center")
        self.line(x, 125, self.right, 125, 0.45, 0.6)

    def nav(self):
        y = self.height - 40
        self.line(36, y - 6, self.right, y - 6, 0.58, 0.45)
        self.text(
            self.one_line(self.hero, 146, "Bold", 8.2) + "    /    " + str(self.character.get("level", "")),
            37,
            y,
            8.2,
            "Bold",
        )
        for dx, t, p in [(87, "FRONT    /    01", 1), (0, "GUIDE    /    02", 2)]:
            if (p == 1 and not self.has_front) or (p == 2 and not self.has_guide):
                continue
            self.text(t, self.right - dx, y, 7.4, "Head", 0.12, "right")
            self.jump(self.right - dx - 76, y - 3, 77, 14, p)

    def directory(self):
        labels = {
            "front": "At the table",
            "front / core": "At the table",
            "front / primitives": "At the table",
            "blank workbench": "Composition notes",
            "workbench / compositions": "Composition notes",
            "workbench / acquisitions": "Composition notes",
            "guide": "Guide and symbols",
            "play details": "Output and resources",
            "companion notes": "Companion sheets",
            "primitive continuation": "More primitive rules",
            "capabilities and effects": "Capabilities and effects",
            "equipment": "Inventory",
            "item rules": "Individual items",
            "full authored rules": "Full primitive rules",
            "identity and notes": "Story and heritage",
            "companion": "Companion sheets",
            "companion continuation": "Companion sheets",
        }
        groups = defaultdict(list)
        for r in self.roles:
            title = labels.get(r["role"], r.get("chapter"))
            if self.combine and r["role"] == "capabilities and effects":
                title = "Capabilities, effects and primitives"
            if r.get("vehicle"):
                title = "Vehicle sheets"
            if title:
                groups[title].append(r["page"])
        return groups

    def verb_reminders(self, x, y, w):
        """Only explicit purchases light up. Tiers do not imply lower tiers."""
        self.titlebar(x, y, w, "VERB REMINDERS", "Highlighted tiers are owned. Keep to the purchased scope.")
        for i, (tier, body) in enumerate(VERBS.items()):
            ids = self.grants["VERB_TIER"][tier]
            a = x if self.landscape else x + (i % 2) * (w + 10) / 2
            u = y + 22 + (i * 16 if self.landscape else (i // 2) * 23)
            span = w if self.landscape else (w - 10) / 2
            # A narrow badge can reduce two purchases to "+2", leaving no
            # destination for the reader. Keep at least one full P number.
            width = 60 if len(ids) > 1 else 44
            if ids:
                self.strap(a, u, width, 13)
                self.text(tier, a + 10, u + 2.8, 8.3, "Head", 1, "center")
                refs = label_list(ids, width - 21, 7.3)
                if not refs.startswith(ids[0]):
                    refs = ids[0]
                self.text(refs, a + width / 2 + 6, u + 3.1, 7.3, "Head", 1, "center")
            else:
                self.text(tier, a + 10, u + 2.8, 8.3, "Head", 0.21, "center")
                self.line(a + 21, u + 6, a + 41, u + 6, 0.65, 0.4)
            self.plain(body, a + width + 5, u + 1, span - width - 7, 9.5, 10.2)

    def guide_panel(self, j):
        f = self.landscape
        x = 36
        w = self.sw
        if not j:
            self.folio_title("The character at a glance", "Select a page number or follow it in print.")
            y = 135
            self.strap(x, y, w, 77)
            a = x + 12
            portrait = self.media(portrait=True)
            if portrait:
                self.paint_media(
                    portrait,
                    a,
                    y + 8,
                    60,
                    60,
                    "guide_portrait",
                    True,
                    self.character.get("portraitFrame") or {},
                )
                a += 71
            self.text(self.one_line(self.hero, w - 111, "FolioSerif", 18), a, y + 10, 18, "FolioSerif", 1)
            sub = "   /   ".join(
                (i.get("heritage") or {}).get("name", "") for i in self.character.get("heritageLinks", [])
            )
            self.text(
                self.one_line(sub or "Character record", self.right - a - 14, "FolioItalic", 10),
                a,
                y + 34,
                10,
                "FolioItalic",
                1,
            )
            self.text(
                f"Level {self.character.get('level', '?')}    /    {ordinary_bu_spent(self.character)} BU spent    /    {available_bu(self.character)} free",
                a,
                y + 55,
                9,
                "Head",
                1,
            )
            span = w if f else 237
            self.titlebar(x, 223, span, "IN THIS FOLIO")
            y = 245
            groups = self.directory()
            step = min(22, ((541 if f else 519) - 245) / len(groups))
            for t, pgs in groups.items():
                label = f"{min(pgs):02}" if min(pgs) == max(pgs) else f"{min(pgs):02}–{max(pgs):02}"
                self.strap(x, y, 42, 13)
                self.text(label, x + 21, y + 2, 8.4, "Head", 1, "center")
                self.text(t, x + 49, y + 0.4, 10.5, "Bold")
                self.jump(x, y, span, step, min(pgs))
                self.line(x + 47, y + step - 3, x + span, y + step - 3, 0.68, 0.38)
                y += step
            if f:
                return
        x = 36 if f else 291
        span = w if f else self.right - x
        y = 82 if f else 223
        self.titlebar(x, y, span, "HOW TO READ THE SHEET")
        y += 24
        for t, body in [
            (
                "Practice hexagons",
                "Empty means untrained. A dot means proficient. A filled hexagon means expertise. A dot in Owned Access marks a purchase.",
            ),
            (
                "Roll symbols",
                "Double arrows show Advantage or Disadvantage. The number gives the net stacks. Barred arrows set a minimum or maximum result.",
            ),
            (
                "Bonuses and conditions",
                "The total already includes its listed sources. An asterisk flags a condition. Check the breakdown before adding a bonus.",
            ),
            (
                "Range and scaling",
                "The distances are examples. Agree on a scale and units for your setting. Diamonds describe intent. Range and output dice require access.",
            ),
        ]:
            y += self.paragraph("<b>" + t + "</b>" + ("   " if f else "<br/>") + body,
                                x + 1, y, span - 3, 9.8, 11.4) + 5
        if not f and self.allies and y < 430:
            self.titlebar(x, 429, span, "COMPANIONS AND VEHICLES")
            for i, r in enumerate([r for r in self.roles if r["role"] == "companion"][:6]):
                ally = self.allies[i]
                a = x + (i % 2) * 134
                v = 452 + (i // 2) * 23
                art = self.media(
                    dict(entity_kind="companion", source_id=ally.get("portraitKey")), portrait=True
                )
                if art:
                    self.paint_media(
                        art, a, v, 19, 19, "guide_companion", True, ally.get("portraitFrame") or {}
                    )
                self.text(self.one_line(ally["name"], 76, "Bold", 10.1), a + 24, v + 4, 10.1, "Bold")
                self.text(str(r["page"]), a + 118, v + 4, 8.8, "Head", 0.1, "right")
                self.jump(a, v, 126, 21, r["page"])
        if not f and not self.allies and "inventory" in self.modules and self.groups["items"] and y < 429:
            self.titlebar(x, 429, span, "EQUIPMENT", "See inventory for all copies.")
            for i, item in enumerate(self.groups["items"][:4]):
                v = 451 + 17 * i
                self.tag(x, v, item["ref"])
                self.text(self.one_line(item["name"], 156, "Body", 9.6), x + 32, v + 1, 9.6, "Body")
                self.text(
                    "Equipped" if item["equipped"] else "Carried",
                    x + span - 3,
                    v + 1,
                    9.1,
                    "Bold",
                    0.15,
                    "right",
                )
        if f:
            bypage = defaultdict(list)
            for r in self.placed:
                if r.get("area") == "full authored rules" and r.get("ref", "").startswith("P"):
                    bypage[r["page"]].append(r["ref"])
            self.titlebar(x, 222, span, "PRIMITIVE INDEX" if bypage else "OWNED PIECES")
            if not bypage:
                self.text("Read the source references on the front.", x, 244, 9.5, "Body")
            self.index_links(bypage, x, 244, 3, 114)
        if not f:
            x = 36
            span = w
        self.verb_reminders(x, 262 if f else 526, span)
        y = 354 if f else 601
        self.titlebar(
            x,
            y,
            span,
            "READING A COMPOSITION",
            "Follow the references to the full rules."
            if {"primitives", "compositions"} <= self.modules
            else "",
        )
        y += 23
        for i, (tag, hint) in enumerate(
            [
                ("CAPABILITY", "A saved way to act"),
                ("EFFECT", "What the action produces"),
                ("PRIMITIVE", "A permission you own"),
            ]
        ):
            cell = (span + 9) / 3
            a = x + i * cell
            self.molding(a, y, cell - 9, 70, 0.978)
            if self.chain:
                row = self.chain[i]
                pill = self.tag(a + 5, y + 6, row["ref"])
                self.text(tag, a + 9 + pill, y + 9, 6.8, "Head")
                self.plain(
                    self.one_line(row["name"], (cell - 19) * 1.7, "Bold", 9.9),
                    a + 6,
                    y + 21,
                    cell - 20,
                    9.9,
                    10.6,
                )
            else:
                self.text(tag, a + 7, y + 10, 7.2, "Head")
            self.plain(hint, a + 6, y + 45, cell - 20, 9, 10.1)
        y += 77
        self.plain(
            "Combine owned pieces. Agree on scale, risk and Cost before rolling. Routine use may need no extra Cost.",
            x + 3,
            y,
            span - 6,
            9.7,
            11.6,
        )
        y += 27 if f else 18
        self.molding(x, y, span, 56 if f else 44, 0.956)
        self.seal(x + 26, y + (28 if f else 22), 15)
        self.text("PB", x + 26, y + (23 if f else 17), 9.4, "Head", 0.1, "center")
        self.text("DAMAGE AT THIS TABLE", x + 53, y + 8, 7.9, "Head")
        self.plain(
            "Roll the acting PB in dice per eligible hit. Keep written exceptions. Agree on Cost for the whole sequence before rolling.",
            x + 53,
            y + 22,
            span - 62,
            9.6,
            11.4,
        )
        if not f:
            y += 50
            bypage = defaultdict(list)
            for r in self.placed:
                if r.get("area") == "full authored rules" and r.get("ref", "").startswith("P"):
                    bypage[r["page"]].append(r["ref"])
            if bypage:
                self.titlebar(x, y, span, "PRIMITIVE INDEX")
                self.index_links(bypage, x, y + 22, 4, 133)

    def index_links(self, bypage, x, y, capacity, step):
        pages = list(bypage.items())
        for i, (page, refs) in enumerate(pages[:capacity]):
            a = x + i * step
            if i == capacity - 1 and len(pages) > capacity:
                text = f"More    /    pp. {page}–{pages[-1][0]}"
            else:
                text = f"{refs[0]} – {refs[-1]}    /    p. {page}"
            self.text(text, a, y, 9.5, "Bold")
            self.jump(a, y - 3, step - 8, 16, page)

    def finish_directory(self):
        last = self.page
        self.page = 2
        for j in range(2 if self.landscape else 1):
            self.panel = j
            self.origin_x = (self.page_size[0] - self.width) * j if self.landscape else 0
            self.c.beginForm(
                "Guide" + str(j) if self.landscape else "CharacterGuide", 0, 0, self.width, self.height
            )
            self.guide_panel(j)
            self.text("FRONT    /    01", self.right, self.height - 40, 7.7, "Head", 0.1, "right")
            self.c.endForm()
        self.panel = 0
        self.origin_x = 0
        self.page = last

    def opening(self, key, title, subtitle):
        self.begin(key, title)
        self.roles[-1]["chapter"] = title
        self.folio_title(title, subtitle)

    def pair(self, key, title, subtitle, one, two):
        self.opening(key, title, subtitle)
        one(36, 138, self.sw, 395 if self.landscape else 312)
        if self.landscape:
            self.nav()
            self.end()
            self.opening(key, title, subtitle)
        two(36, 138 if self.landscape else 465, self.sw, 395 if self.landscape else 312)
        self.nav()
        self.end()

    def fields(self, x, y, w, h, labels, n=1):
        gap = 12
        cw = (w + gap) / len(labels) - gap
        for i, t in enumerate(labels):
            a = x + i * (cw + gap)
            self.text(t.upper(), a + 1, y, 7.35, "Head")
            for j in range(n):
                self.write(a + 2, y + 10 + j * (h - 12) / n, cw - 3, (h - 12) / n - 2, "field")

    def form(self, title, sections, intro=""):
        def draw(x, y, w, h):
            self.titlebar(x, y, w, title)
            y += 24
            h -= 24
            if intro:
                ht = self.plain(intro, x + 2, y, w - 6, 10.4, 12.4) + 10
                y += ht
                h -= ht
            unit = (h - 14 * len(sections)) / sum(n for _, n in sections)
            for names, n in sections:
                dy = 14 + unit * n
                self.fields(x, y, w, dy, names, n)
                y += dy

        return draw

    def extras(self):
        if self.landscape and self.panel:
            self.opening("notes", "Table notes", "Keep rulings and source changes here.")
            self.form(
                "AGREED CHANGES",
                [(["Source", "Date"], 1), (["What changed"], 6), (["When to revisit it"], 2)],
            )(36, 140, self.sw, 390)
            self.nav()
            self.end()

    def calculations(self, x, y, w, h):
        self.titlebar(x, y, w, "PRACTICE TOTALS", "Saved values include the listed contributions.")
        y += 25
        step = (h - 48) / 10
        for i, (name, formula, val, off) in enumerate(self.facts):
            v = y + step * i
            if off:
                self.rect(x, v - 3, w, step - 1, 0.946)
            self.practice_mark(
                x + 7, v + 5, name.lower(), training_level(self.practices[name.lower()], self.stats["pb"])
            )
            self.text(name, x + 16, v, 10.4, "Bold")
            self.text(self.one_line(formula, w - 142, "Body", 9.7), x + 91, v, 9.7, "Body")
            if off:
                self.text(
                    number(int(val) - off, True) + "  /  " + val + " *",
                    x + w - 5,
                    v,
                    10.4,
                    "Head",
                    0.1,
                    "right",
                )
            else:
                self.text(val, x + w - 5, v, 10.4, "Head", 0.1, "right")
            self.line(x + 3, v + step - 5, x + w - 3, v + step - 5, 0.65, 0.38)
        self.plain(
            "Use the final value for the roll. A printed P number identifies its source.",
            x + 3,
            y + 10 * step,
            w - 5,
            9.3,
            11,
        )

    def numbers(self, x, y, w, h):
        self.titlebar(x, y, w, "SAVES AND ATTACKS", "The attribute already includes permanent changes.")
        y += 26
        s = self.stats
        for i, (att, ps) in enumerate(GROUPS):
            k = att.lower()
            v = y + 24 * i
            base = s["attributes"][k]
            atk = self.attack_score(k)
            self.text(att, x + 2, v, 10.6, "Bold")
            self.text("Base " + number(base, True), x + 72, v, 9.8, "Body")
            self.text("Save " + number(s["saves"][k], True), x + 143, v, 9.8, "Body")
            if atk is not None:
                self.text("Attack " + number(atk, True), x + 207, v, 9.8, "Body")
            refs = (
                self.sources[k]
                + self.sources[k + "_save"]
                + self.sources[k + "_attack"]
                + self.sources["attack"]
            )
            self.text(label_list(refs, w - 267, 8.3), x + w - 1, v, 8.3, "Head", 0.1, "right")
            self.line(x, v + 16, x + w, v + 16, 0.64, 0.42)
        y += 77
        self.plain(
            "DC "
            + value(s["dc"])
            + ". Attack and save totals include resolved modifiers. Check each conditional source before use.",
            x + 2,
            y,
            w - 6,
            9.8,
            11.4,
        )
        y += 36
        self.titlebar(x, y, w, "VITALITY AND CARRYING CAPACITY")
        y += 27
        for i, (t, n, k) in enumerate(
            [
                ("Vitality", s["vitality"], "vit"),
                ("Rest cap", s["restCap"], "restCap"),
                ("Slots", s["slotCapacity"], "slots"),
                ("Load limit", s["carryCapacity"], "load"),
            ]
        ):
            a = x + i * (w + 6) / 4
            cw = (w + 6) / 4 - 6
            self.molding(a, y, cw, 49, 0.97)
            self.text(t.upper(), a + 7, y + 6, 7.3, "Head")
            self.text(str(n), a + 7, y + 19, 12, "Head")
            self.text(label_list(self.sources[k], cw - 14, 7.5), a + 7, y + 35, 7.5, "Head")
        y += 61
        stop = 535 if self.landscape else 778
        if stop - y >= 45:
            self.fields(x, y, w, stop - y, ["Table ruling", "Source"], max(1, int((stop - y - 14) / 20)))

    def build(self, x, y, w, h):
        self.titlebar(x, y, w, "01    START WITH AN INTENT", "Reuse an effect or combine owned pieces.")
        y += 25
        if self.chain:
            cap, e, p = self.chain
            self.molding(x, y, w, 77, 0.975)
            for i, (kind, part) in enumerate(zip(["Capability", "Effect", "Primitive"], self.chain)):
                v = y + 9 + i * 21
                self.tag(x + 9, v, part["ref"])
                self.text(kind.upper(), x + 44, v + 2, 7.4, "Head")
                self.text(self.one_line(part["name"], w - 119, "Bold", 10.4), x + 108, v + 1, 10.4, "Bold")
            y += 89
            cue = "Keep " + p["ref"] + " and change the goal. Which other permission would let you reach it?"
        else:
            cue = "Choose a primitive and describe what you want to change."
        self.plain(cue, x + 2, y, w - 5, 10, 12)
        y += 31
        self.fields(x, y, w, 61, ["Name or phrase", "Intended change"], 2)
        self.form(
            "02    CHOOSE YOUR PIECES",
            [(["Primitives", "Effects", "Item or ally"], 1), (["What each piece allows"], 2)],
        )(x, y + 65, w, h - 210)

    def advancement(self, x, y, w, h):
        b = self.character.get("buBalance") or {}
        self.titlebar(x, y, w, "CHARACTER BUDGET", self.debt_text())
        y += 25
        for i, (t, n) in enumerate(
            [
                ("Level", self.character.get("level", "?")),
                ("Pool", b.get("progressionPool", "?")),
                ("Spent", ordinary_bu_spent(self.character)),
                ("Free", available_bu(self.character)),
            ]
        ):
            a = x + i * (w + 6) / 4
            self.molding(a, y, (w + 6) / 4 - 6, 44, 0.957)
            self.text(t.upper(), a + 7, y + 6, 7.7, "Head")
            self.text(str(n), a + 7, y + 20, 12, "Head")
        y += 57
        self.titlebar(x, y, w, "EXTERNAL BU", "Keep equipment and participating allies separate.")
        y += 23
        self.plain(
            "Item BU "
            + str(b.get("itemBuSpent", "?"))
            + "    /    External BU = items + participating companions + vehicles + other agreed contributions. Count each once.",
            x + 2,
            y,
            w - 6,
            10.3,
            12,
        )
        y += 33
        self.fields(x, y, w, 41, ["Companions", "Vehicles", "Other", "External total"])
        y += 46
        self.form("ACQUISITIONS", [(["When", "Piece or permission", "BU change"], 3)])(x, y, w, h - 184)

    def state(self, x, y, w, h):
        self.titlebar(x, y, w, "SESSION RECORD", "Use a fresh copy when needed.")
        self.fields(x, y + 25, w, 44, ["Scene or date", "Vitality", "Rest left"])
        y += 78
        if self.pools:
            self.titlebar(x, y, w, "RESOURCE HISTORY")
            y += 23
            self.plain(
                "Use the recovery rule for each resource. Agree on consequences in context. A resource is not a spell slot.",
                x + 2,
                y,
                w - 4,
                9.8,
                11.5,
            )
            self.fields(x, y + 40, w, h - 152, ["Resource", "Change", "Reason"], 4)
        else:
            self.form(
                "EFFECTS IN PLAY",
                [
                    (["Source and effect", "Who is affected"], 2),
                    (["Upkeep", "Ends when"], 2),
                    (["What changed"], 2),
                ],
            )(x, y, w, h - 80)

    def journal(self, x, y, w, h):
        self.fields(x, y, w, 44, ["Session and date", "Elapsed time", "Destination"])
        self.titlebar(x, y + 50, w, "ROUTE AND EVIDENCE", "Sketch a place, a path or a clue.")
        ht = h - 80
        self.molding(x, y + 76, w, ht, 1)
        for j in range(1, int(ht / 13)):
            for i in range(1, int(w / 13)):
                self.circle(x + 13 * i, y + 76 + j * 13, 0.43, 0.70, 0.2, 0.77)

    def cards(self):
        pool = []
        for r in self.skills + self.conditional + self.timing:
            text = r.get("rule") or r.get("verbose", "")
            if not text or text == "Table-resolved rule":
                continue
            if (
                self.plain(text, 0, 0, 217, 10, 11.7, False) + self.plain(r["name"], 0, 0, 185, 12, 13, False)
                > 130
            ):
                continue
            pool.append((r, text))
        pool = sorted(pool, key=lambda p: -len(p[1]))[:4]
        pool.sort(key=lambda p: p[0]["ref"])
        for j in range(2 if self.landscape else 1):
            self.opening(
                "field cards",
                "Field cards",
                "Print single-sided. Cut between the cards and keep the full sheet for references.",
            )
            for i in range(2 if self.landscape else 4):
                idx = j * 2 + i
                a = 36 if self.landscape else 36 + (i % 2) * 268
                v = 137 + (i if self.landscape else i // 2) * (207 if self.landscape else 326)
                w = self.sw if self.landscape else 255
                h = 195 if self.landscape else 313
                self.molding(a, v, w, h, 0.99)
                self.strap(a + 6, v + 6, w - 12, 20)
                self.text(self.one_line(self.hero, w - 130, "Head", 9.2), a + 14, v + 11, 9.2, "Head", 1)
                self.text("SWORDWEAVE    /    " + str(idx + 1), a + w - 14, v + 12, 7, "Head", 1, "right")
                y = v + 38
                if idx < len(pool):
                    r, body = pool[idx]
                    self.tag(a + 13, y, r["ref"])
                    y += max(16, self.plain(r["name"], a + 45, y, w - 59, 12, 13, True)) + 5
                    y += self.plain(body, a + 14, y, w - 28, 10, 11.7) + 9
                else:
                    self.fields(a + 12, y, w - 24, 42, ["Piece", "Source"])
                    y += 49
                if y + 31 < v + h:
                    self.fields(
                        a + 13,
                        y,
                        w - 26,
                        v + h - y - 8,
                        ["New use or ruling"],
                        max(1, int((v + h - y - 20) / 21)),
                    )
                assert y <= v + h, (idx, y - v)
            self.nav()
            self.end()
