"""Shared character reference and front-page typesetting. Source resolution remains in renderer.py."""

import re
from collections import defaultdict
from xml.sax.saxutils import escape

from reportlab.pdfbase import pdfmetrics

from .renderer import (
    DICE,
    DISTANCES,
    GROUPS,
    RANGES,
    RuntimeFolio,
    available_bu,
    clean,
    markdown_html,
    number,
    ordinary_bu_spent,
    training_level,
)


def measure(s, f="Body", size=9):
    return pdfmetrics.stringWidth(clean(s), f, size)


def value(n, signed=False):
    return number(n, signed) or "?"


def label_list(ids, width, size=7):
    for i in range(len(ids), -1, -1):
        s = " ".join(ids[:i]) + (" +" + str(len(ids) - i) if i < len(ids) else "")
        if measure(s, "Head", size) <= width:
            return s
    return ""


PRINTED_TARGETS = {"move", "vit", "slots", "load", "dc", "attack"}
for attribute, practices in GROUPS:
    PRINTED_TARGETS.update((attribute.lower(), attribute.lower() + "_save", *practices))


def target(m):
    t = m.get("target", "").lower()
    meta = m.get("metadata") or {}
    scope = (meta.get("targetScope") or {}).get("values") or []
    if len(scope) > 1 or meta.get("recipient", "SELF") != "SELF":
        return
    key = scope[0].lower() if scope else ""
    if t == "action_roll" and key.endswith("_save"):
        return key
    if t == "action_roll" and key == "attack_roll":
        return "attack"
    if t in ("attribute", "skill_practice_check") and key:
        return key
    if t.startswith("attribute."):
        return t.split(".")[1]
    if t.startswith("saving_throw."):
        return t.split(".")[1] + "_save"
    if t == "speed" or t.startswith("speed."):
        return "move"
    return {"max_vitality": "vit", "equip_slot": "slots", "carry_capacity": "load", "save_dc": "dc"}.get(t)


class ReferencePages(RuntimeFolio):
    def __init__(self, *args):
        super().__init__(*args)
        self.sources = defaultdict(list)
        self.grants = defaultdict(lambda: defaultdict(list))
        self.conditional = []
        self.skills = []
        self.front_rows = []
        self.guide_links = []
        self.timing = []
        for r, link in zip(self.rows, self.character.get("primitiveLinks") or []):
            p = link.get("primitive") or {}
            rule = p.get("mechanicalRule") or {}
            mods = p.get("hardModifiers") or []
            ref = r["ref"]
            kind = r["category"]
            # Only the resolver's actual purchase can place a marker on the front.
            v = r["permission"]["value"]
            cond = r["permission"]["status"] == "Conditional"
            if r["rule"] == "Table-resolved rule" and r["verbose"]:
                r = dict(r, rule=r["verbose"])
            if cond:
                self.conditional.append(r)
                continue
            if r.get("needs_review") or r["is_mirrored"]:
                self.skills.append(r)
                continue
            if str(kind).upper().replace(" ", "_") in ("ACTION_ECONOMY", "BOSS_ECONOMY") or rule.get(
                "family"
            ) in ("MULTIATTACK", "SCALING_MULTIATTACK", "LEGENDARY_CADENCE", "ACTION_MULTIPLICATION"):
                self.timing.append(r)
                continue
            if len(mods) == 1 and mods[0].get("target") == "combat_action":
                self.timing.append(r)
                continue
            if (
                len(mods) == 1
                and mods[0].get("target", "").startswith("attack_bonus.")
                and mods[0].get("operation") == "add"
                and isinstance(mods[0]["value"], (float, int))
                and not r["is_mirrored"]
                and (mods[0].get("metadata") or {}).get("recipient", "SELF") == "SELF"
                and mods[0].get("stacking", "stack") == "stack"
            ):
                axis = mods[0]["target"].split(".")[-1].lower()
                if axis in ("physical", "magical", "mental") and self.attack_score(axis) is not None:
                    self.sources[axis + "_attack"].append(ref)
                    continue
            if len(mods) == 1:
                m = mods[0]
                k = target(m)
                # Collapse a bonus only if a printed stat can carry its reference.
                if k not in PRINTED_TARGETS or (k == "attack" and self.attack_score("physical") is None):
                    k = None
                n = m.get("value")
                if (
                    k
                    and m.get("operation") == "grant"
                    and isinstance(n, dict)
                    and n.get("text") == "proficiency"
                    and not r["is_mirrored"]
                ):
                    self.sources[k].append(ref)
                    continue
                if isinstance(n, dict):
                    n = n.get("value") if n.get("kind") == "number" else None
                if k and m.get("operation") in ("add", "subtract") and isinstance(n, (int, float)):
                    if k == "attack" and m.get("stacking", "stack") != "stack":
                        k = None
                    if k:
                        self.sources[k].append(ref)
                        continue
            if kind == "DOMAIN" and v:
                v = re.sub(r"\b(?:ii|iii|iv)\b", lambda m: m[0].upper(), v, flags=re.I)
            valid = (
                kind == "VERB_TIER"
                and v in ["I", "II", "III", "IV"]
                and not mods
                or kind == "DOMAIN"
                and v
                and not mods
                or kind == "RANGE"
                and v in RANGES
                or kind == "INTENSITY_DICE"
                and v in DICE[1:]
            )
            if valid and not r["is_mirrored"]:
                self.grants[kind][v].append(ref)
                continue
            self.skills.append(r)
        self.front_rows = self.skills + self.timing + self.conditional
        self.toc = {}
        self.byid = {r["ref"]: r for r in self.groups["effects"]}
        self.reusable = set()
        for link in self.character.get("effectLinks") or []:
            e = link.get("effect") or {}
            eid = e.get("id", link.get("effectId"))
            pin = link.get("versionId") or e.get("versionId")
            self.reusable.update(
                i
                for i, r in self.byid.items()
                if str(eid) == str(r["source_id"])
                and (not pin or pin == r["version_id"])
                and r["is_mirrored"] == bool(link.get("isMirrored", e.get("isMirrored", False)))
            )

    def end(self):
        if self.roles and self.roles[-1]["role"] in (
            "equipment",
            "effect library",
            "capabilities and effects",
            "item rules",
            "full authored rules",
            "primitive continuation",
        ):
            x = self.left
            self.line(x, self.height - 43, self.right, self.height - 43, 0.67, 0.4)
            self.text(
                "P   Primitive       E   Effect       C   Capability       I   Item",
                x + 3,
                self.height - 40,
                7.45,
                "Body",
                0.2,
            )
            if self.has_guide and not self.landscape:
                self.text("GUIDE    /    02", self.right - 79, self.height - 40, 7.15, "Head", 0.12, "right")
                self.guide_links.append(
                    (self.page, (self.right - 142, self.height - 42, self.right - 78, self.height - 30), 2)
                )
            if self.has_front:
                self.text("FRONT    /    01", self.right - 5, self.height - 40, 7.15, "Head", 0.12, "right")
        super().end()

    def connect(self, writer):
        from pypdf.annotations import Link

        def add(page, rect, dest):
            link = writer.add_annotation(page, Link(rect=rect, target_page_index=dest))
            link["/Dest"][0] = writer.pages[dest].indirect_reference

        # Keep chapters easy to reach in a normal desktop PDF viewer.
        writer.root_object.pop("/Outlines", None)
        names = {
            "guide": "The character at a glance",
            "front / core": "Character",
            "front / primitives": "Primitive index",
            "workbench / compositions": "Workbench",
            "front": "Character",
            "capabilities and effects": "Capabilities and effects",
            "full authored rules": "Primitives",
            "equipment": "Inventory",
            "item rules": "Item cards",
            "identity and notes": "Story and advancement",
            "blank workbench": "Workbench",
            "primitive continuation": "Primitive index continued",
        }
        seen = set()
        for row in self.roles:
            section = row["role"]
            title = row.get("chapter") or (
                row.get("companion") if section == "companion" else names.get(section)
            )
            if section == "capabilities and effects" and self.combine:
                title = "Capabilities, effects and primitives"
            if title and title not in seen:
                writer.add_outline_item(title, row["page"] - 1)
                seen.add(title)
        # Resolve destinations only once the final pages exist.
        for r in self.placed:
            ref = r.get("ref")
            if not ref or r["area"] in ("front", "primitive_rules", "owned_access"):
                continue
            if ref.startswith("P") and r["area"] != "full authored rules":
                continue
            if ref.startswith("E") and r["area"] == "effect library":
                self.toc[ref] = r["page"]
            else:
                self.toc.setdefault(ref, r["page"])
        for pg, box, dest in self.guide_links:
            a, b, c, d = box
            if dest != pg and 1 <= dest <= len(writer.pages):
                add(pg - 1, (a, self.height - d, c, self.height - b), dest - 1)
        for t in self.texts:
            if (
                t["page"] == 1
                and "Continue on page " in t["text"]
                and len(writer.pages) > (2 if self.has_guide else 1)
            ):
                x, y, X, Y = t["box"]
                add(0, (x - 1, self.height - Y - 1, X + 1, self.height - y + 1), 2 if self.has_guide else 1)
            if self.has_guide and t["text"] == "GUIDE    /    02" and t["page"] != 2:
                x, y, X, Y = t["box"]
                add(t["page"] - 1, (x - 1, self.height - Y - 1, X + 1, self.height - y + 1), 1)
            if t["text"] == "FRONT    /    01":
                x, y, X, Y = t["box"]
                add(t["page"] - 1, (x - 2, self.height - Y - 2, X + 2, self.height - y + 2), 0)
            ids = re.findall(r"(?<![.\w])(?:I[0-9]+\.)?[PEIC][0-9]{2,}(?![.\w])", t["text"])
            if not ids:
                continue
            x, y, X, Y = t["box"]
            if Y - y > 16:
                continue
            for ref in dict.fromkeys(ids):
                to = self.toc.get(ref)
                if not to or to == t["page"]:
                    continue
                start = t["text"].find(ref)
                a = x + measure(t["text"][:start], t["font"], t["size"])
                b = a + measure(ref, t["font"], t["size"])
                add(t["page"] - 1, (a - 1, self.height - Y - 1, b + 1, self.height - y + 1), to - 1)

    def tag(self, x, y, ref):
        w = max(24, measure(ref, "Head", 7.4) + 9)
        self.strap(x, y, w, 12)
        self.text(ref, x + w / 2, y + 2.7, 7.4, "Head", 1, "center")
        return w

    def titlebar(self, x, y, w, text, hint=""):
        ww = measure(text, "Head", 8) + 21
        self.strap(x, y, ww, 16)
        self.text(text, x + 10, y + 4.4, 8, "Head", 1)
        if measure(hint, "Body", 8.8) > w - ww - 20:
            hint = ""
        b = x + w - measure(hint, "Body", 8.8)
        self.line(x + ww + 3, y + 7, b - 6, y + 7, 0.44, 0.55)
        self.line(x + ww + 7, y + 9, b - 11, y + 9, 0.7, 0.4)
        if hint:
            self.text(hint, x + w, y + 3.4, 8.8, "Body", 0.12, "right")

    def keyline(self, x, y, w, lab, nums):
        self.text(lab, x, y, 7.3, "Head", 0.27)
        self.text(label_list(nums, w - measure(lab, "Head", 7.3) - 4), x + w, y, 7, "Head", 0.09, "right")

    def summary(self):
        c = self.character
        s = self.stats
        x = self.left
        w = self.right - x
        portrait = self.media(portrait=True)
        a = x
        if portrait:
            self.paint_media(
                portrait, x, 81, 39, 39, "character_portrait", True, c.get("portraitFrame") or {}
            )
            a += 46
        title = c.get("name") or "Character"
        size = min(18.5, max(12, 18.5 * (292 - a) / max(1, measure(title, "Display", 18.5))))
        self.text(self.one_line(title, 301 - a, "Display", size), a, 99 - size, size, "Display")
        concept = c.get("concept") or "   /   ".join(
            clean((i.get("heritage") or {}).get("name")) for i in c.get("heritageLinks") or []
        )
        if self.plain(concept, 0, 0, 292 - a, 8.5, 9.2, False) <= 18.5:
            self.plain(concept, a, 102, 292 - a, 8.5, 9.2)
        else:
            self.text(self.one_line(concept, 292 - a, "Body", 9.4), a, 105, 9.4, "Body")
        b = c.get("buBalance") or {}
        self.molding(319, 81, 240, 26, 0.94)
        self.seal(319, 94, 17)
        self.text(value(c.get("level")), 319, 89, 11, "Head", 0.08, "center")
        for xx, k, v in [
            (361, "LEVEL / BU", value(ordinary_bu_spent(c)) + " / " + value(b.get("progressionPool"))),
            (432, "FREE", value(available_bu(c))),
            (
                512,
                "EXTERNAL BU" if "externalBuSpent" in b else "ITEM BU",
                value(b.get("externalBuSpent", b.get("itemBuSpent"))),
            ),
        ]:
            self.text(k, xx, 84, 6.6, "Head", 0.28, "center")
            self.text(v, xx, 94, 10, "Head", 0.1, "center")
        self.text(self.debt_text(), 557, 111, 8.3, "Body", 0.18, "right")
        self.molding(x, 125, w, 42, 0.986)
        a = x + 8
        for k, t, ww in [
            ("vit", "VITALITY", 122),
            ("restCap", "REST CAP", 106),
            ("dc", "DC", 60),
            ("pb", "PB", 48),
            ("move", "MOVEMENT / FT", 172),
        ]:
            self.keyline(a, 131, (65 if k == "move" else ww - 12), t, self.sources[k])
            if k == "move":
                self.text("USED", a + 98, 131, 6.4, "Head")
                self.write(a + 121, 128, 34, 10, "movement_used")
            if k == "move":
                self.text(self.movement_text(("walk", "climb", "swim")), a, 143, 9.3, "Bold")
                self.text(self.movement_text(("burrow", "fly")), a, 154, 8.6, "Body")
            else:
                num = value(s["vitality" if k == "vit" else k], k == "pb")
                self.value(
                    num,
                    a + measure(num, "Head", 13) / 2,
                    145,
                    13,
                    {"vit": "vitality_max", "restCap": "rest_cap"}.get(k, k),
                )
                if k in ("vit", "restCap"):
                    self.text("CURRENT" if k == "vit" else "LEFT", a + 37, 142, 6.2, "Head", 0.3)
                    self.write(
                        a + 36, 151, ww - 49, 10, "current_vitality" if k == "vit" else "recovery_remaining"
                    )
            a += ww
            if k != "move":
                self.line(a - 6, 130, a - 6, 162, 0.67, 0.5)
        lookup = {r["practice"].lower(): r for r in s["practices"]}
        for j, (name, ps) in enumerate(GROUPS):
            k = name.lower()
            a = 36 + j * 176.7
            hot = k == str(c.get("attrProficient")).lower()
            u = 173
            end = a + 160
            self.molding(a, u, 170, 260 - u, 0.98 if hot else 1)
            self.seal(a + 24, u + 22, 16.5)
            self.attribute_value(name, a + 24, u + 22, 16.5, 13)
            self.strap(a + 44, u + 5, 120, 14)
            self.text(name.upper(), a + 52, u + 8, 7.9, "Head", 1)
            if hot:
                self.text("PROFICIENT", end - 2, u + 8, 6.3, "Head", 1, "right")
            sz = 11 if hot else 9
            pb = s["pb"]
            atk = self.attack_score(k)
            for i, (tag, n) in enumerate([("SAVE", s["saves"].get(k)), ("ATK", atk)]):
                if tag == "ATK" and n is None:
                    continue
                xx = a + 51 + 55 * i
                self.text(tag, xx, u + 23, 7.15, "Head" if hot else "Body")
                self.text(value(n, True), xx + 23, u + 21, sz, "Head" if hot else "Body")
            ids = (
                self.sources[k]
                + self.sources[k + "_save"]
                + self.sources["attack"]
                + self.sources[k + "_attack"]
            )
            if ids:
                self.text(label_list(ids, 110), a + 50, u + 33, 6.8, "Head", 0.17)
            else:
                self.line(a + 50, u + 36, end, u + 36, 0.65, 0.38)
            for i, p in enumerate(ps):
                row = lookup.get(p, {})
                yy = 41 + u + i * 11 if len(ps) == 4 else 43 + u + i * 13
                self.practice_mark(a + 14, yy + 4, p, training_level(row, pb))
                self.text(p.title(), a + 23, yy, 9.55, "Body")
                self.text(self.displayed_practice(row), a + 96, yy, 9.2, "Bold", 0.05, "right")
                self.axis_marks("skill_practice_check." + p, a + 101, yy + 7.3, 54)
                if self.sources[p]:
                    left = max(
                        [a + 101]
                        + [
                            m["box"][2] + 2
                            for m in self.roll_annotations
                            if m["target"] == "skill_practice_check." + p
                        ]
                    )
                    self.text(label_list(self.sources[p], end - left), end, yy + 1, 7, "Head", 0.1, "right")

    def owned(self, x, y, w, h):
        self.titlebar(x, y, w, "OWNED ACCESS")
        self.molding(x, y + 21, w, h - 21, 1)
        a = x + 10
        u = y + 33
        b = x + w - 10
        right = y + h

        def head(s, u):
            self.text(s, a, u, 7.6, "Head")
            self.line(a + measure(s, "Head", 7.6) + 6, u + 4, b, u + 4, 0.56, 0.45)

        def tick(xx, yy, s, fam, ids, ww):
            self.practice_mark(xx + 3.5, yy + 4, fam, 1 if ids else 0)
            self.text(s, xx + 11, yy, 9.5, "Bold" if ids else "Body", 0.08 if ids else 0.28)
            if ids:
                self.text(
                    label_list(ids, ww - measure(s, "Bold", 9.5) - 14),
                    xx + ww,
                    yy + 1,
                    7,
                    "Head",
                    0.08,
                    "right",
                )

        head("VERB TIERS", u)
        for j, t in enumerate(["I", "II", "III", "IV"]):
            tick(a + j * 37, u + 16, t, "tier", self.grants["VERB_TIER"][t], 34)
        u += 39
        head("DOMAINS", u)
        u += 13
        dom = self.grants["DOMAIN"]
        compact = right - u < max(233, 175 + len(dom) * 17)
        reach = 140 if compact else 175
        space = right - u - reach - 3 - (35 if self.pools and not compact else 0)
        for t, ids in dom.items():
            lines = self.plain(t, a + 32, u, w - 53, 9.65, 11.3, False)
            if lines > space - (0 if t == list(dom)[-1] else 11):
                self.text(
                    "More in full rules" if "primitives" in self.modules else "More domains omitted",
                    a,
                    u,
                    8.65,
                    "Body",
                )
                break
            self.text(label_list(ids, 31), a, u + 2, 7, "Head", 0.12)
            self.plain(t, a + 32, u, w - 53, 9.65, 11.3)
            step = lines + (2 if compact else 6)
            u += step
            space -= step
        if not dom:
            self.text("No domain recorded", a, u + 2, 9, "Body", 0.3)
        u = right - reach
        head("RANGE   /   TABLE SCALE", u)
        for j, t in enumerate(RANGES):
            yy = u + 14 + (j // 2) * 14 if compact else u + 14 + j * 13.4
            ids = self.grants["RANGE"][t]
            tick(a + 74 * (j % 2) if compact else a, yy, t, "range", ids, 65 if compact else 88)
            if not compact:
                self.text(DISTANCES[j], b, yy + 1, 8.65, "Body", 0.24, "right")

        if self.pools and not compact and h >= 335:
            self.pool_boxes(a, right - 212, w - 20, 28)
        u = right - 75
        head("OUTPUT DICE", u)
        for j, t in enumerate(DICE[1:]):
            tick(a + 49 * (j % 3), u + 16 + 16 * (j // 3), t, "die", self.grants["INTENSITY_DICE"][t], 46)
        self.line(a, right - 28, b, right - 28, 0.65, 0.45)
        self.text(
            "Eligible hit" if any(self.grants["INTENSITY_DICE"].values()) else "Check die access",
            a,
            right - 20,
            9.2,
            "Bold",
        )
        if any(self.grants["INTENSITY_DICE"].values()):
            self.text(value(self.stats["pb"]) + " dice (PB)", b, right - 20, 9.2, "Head", 0.1, "right")

    def choose_density(self):
        counts = {d: self.quick(d, measure_only=True) for d in ("normal", "compact")}
        self.density_measurements = {
            "remaining_records": counts,
            "basis": "Measured quick rules and conditional blocks, with access rail reserved",
        }
        requested = self.options["density"]
        if requested != "auto":
            return requested
        return "compact" if counts["compact"] < counts["normal"] else "normal"

    def quick(self, density, measure_only=False):
        rows = self.skills
        x = 36 if self.landscape else 207
        w = self.right - x
        y = 82 if self.landscape else 267
        conditions = self.conditional

        def block(r, ww, card=False, draw=False, x=0, y=0):
            ref = r["ref"]
            name = r["name"]
            rule = r["rule"]
            html = "<b>" + escape(name) + "</b>" + ("<br/>" if card >= 2 else " · ") + markdown_html(rule)
            inset = [0, 4, 7, 12][card]
            size = [9.2 if density == "compact" else 9.55, 9.5, 9.95, 10.4][card]
            h = self.paragraph(html, x + 30 + inset, y + inset, ww - 32 - inset * 2, size, size * 1.21, False)
            ht = max(13, h) + inset * 2
            if draw:
                if card:
                    self.molding(x, y, ww, ht, 0.983)
                self.tag(x + inset, y + inset, ref)
                self.paragraph(html, x + 30 + inset, y + inset, ww - 32 - inset * 2, size, size * 1.21)
                self.placed.append(dict(r, page=self.page, panel=self.panel, area="front"))
            return ht

        # Try one, two or three columns. Never cut the trigger off its rule.
        options = []
        for nc in range(1, min(3, len(conditions)) + 1):
            ww = (self.right - 36 - (nc - 1) * 12) / nc
            hs = []
            n = 0
            for i in range(0, len(conditions), nc):
                group = conditions[i : i + nc]
                ht = max(block(r, ww) for r in group) + 7
                if sum(hs) + ht > 98:
                    break
                hs.append(ht)
                n += len(group)
            options.append((n, -sum(hs), nc, ww, hs))
        count, neg, nc, ww, hs = max(options) if options else (0, 0, 0, 0, [])
        cy = (552 if self.landscape else 680) + (neg - 21 if count else 0)
        if count and not measure_only:
            self.titlebar(
                36, cy, self.right - 36, "CONDITIONAL RULES", "Only while the stated condition holds."
            )
            u = cy + 22
            for i, h in enumerate(hs):
                for j, r in enumerate(conditions[i * nc : i * nc + nc]):
                    a = 36 + j * (ww + 12)
                    if j:
                        self.line(a - 6, u, a - 6, u + h - 7, 0.63, 0.4)
                    block(r, ww, False, True, a, u)
                u += h
        if not measure_only and not self.landscape:
            self.owned(36, y, 161, cy - y - 5)
        room = cy - y - 22
        extra = conditions[count:]
        pending = []
        if self.timing:
            limit = room / 3
            entries = []
            for row in self.timing:
                ht = block(row, w) + 4
                if ht + 22 > limit:
                    extra.append(row)
                    continue
                entries.append((row, ht))
                limit -= ht
            if entries:
                if not measure_only:
                    self.titlebar(x, y, w, "ACTION ECONOMY", "From owned primitives")
                y += 22
                room -= 22
                for row, ht in entries:
                    if not measure_only:
                        block(row, w, False, True, x, y)
                    y += ht
                    room -= ht

        access_height = cy - 267 - 5
        if self.pools and (
            self.landscape or access_height < max(335, 85 + 175 + len(self.grants["DOMAIN"]) * 17)
        ):
            if not measure_only:
                self.pool_boxes(x, y, w, 28)
            y += 34
            room -= 34
        for cards in range(2 if density == "compact" else 3, -1, -1):
            gap = [6, 3.8, 5, 7][cards]
            dims = [block(r, w, cards) + gap for r in rows]
            if sum(dims) <= room - (21 if extra else 0):
                break
        canfit = sum(dims) <= room and not extra
        # When even unboxed text overflows, keep the full index in sight.
        index = not canfit and len(rows) > 2
        if index:
            # Show authored text even at the densest setting. Continue overflow in full.
            def cue(r, lines):
                text = " ".join(r["rule"].split())
                if not text or text == "Table-resolved rule":
                    text = r["verbose"] or r["narrative"] or "Table-resolved rule"
                # Abbreviate recurring timing and frequency before measuring the excerpt.
                if len(text) > 80:
                    text = re.sub(
                        r"^once per (scene|campaign|long rest|short rest), ", r"1/\1 · ", text, flags=re.I
                    )
                    text = re.sub(
                        r"\b(?:spend|use) (?:one|a) Main Intent and (?:spend )?(\d+ \w+)(?: to |; )",
                        r"Main Intent + \1 · ",
                        text,
                        flags=re.I,
                    )
                    text = re.sub(
                        r"\b(?:spend|use) (?:one|a) Main Intent to ", r"Main Intent · ", text, flags=re.I
                    )
                words = text.split()
                span = w / 2 - 10

                def fits(k):
                    sample = " ".join(words[:k]) + ("..." if k < len(words) else "")
                    return self.plain(sample, 0, 0, span, 9.2, 10, False) <= lines * 10

                lo, hi = 0, len(words)
                while lo < hi:
                    mid = (lo + hi + 1) // 2
                    if fits(mid):
                        lo = mid
                    else:
                        hi = mid - 1
                if lo < len(words):
                    while lo > 1 and words[lo - 1].lower() in (
                        "a",
                        "an",
                        "the",
                        "for",
                        "from",
                        "of",
                        "to",
                        "with",
                        "and",
                        "on",
                        "within",
                        "in",
                        "·",
                    ):
                        lo -= 1
                excerpt = " ".join(words[:lo])
                if lo < len(words) and not excerpt.endswith("."):
                    excerpt = excerpt.rstrip(",;") + "..."
                return excerpt

            from .column_fit import fit_index

            def size_entry(r, lines):
                excerpt = cue(r, lines)
                heading = max(
                    13, self.paragraph("<b>" + escape(r["name"]) + "</b>", 0, 0, w / 2 - 37, 9.8, 11.6, False)
                )
                h = self.plain(excerpt, 0, 0, w / 2 - 10, 9.2, 10, False)
                return (heading + h + 6, excerpt, heading)

            def wide_entry(r):
                html = "<b>" + escape(r["name"]) + "</b>  ·  " + escape(cue(r, 2))
                return max(13, self.paragraph(html, 0, 0, w - 37, 9.2, 10.4, False)) + 3, html

            columns, tail, consumed, height = fit_index(rows, room, bool(extra), size_entry, wide_entry)
            if self.reusable and consumed == len(rows) and not extra and len(self.reusable) <= 8:
                # Reserve the reusable effect index when all primitives still fit.
                reserve = 26 + sum(
                    self.plain(self.byid[ref]["name"], 0, 0, w - 36, 10, 12, False) + 5
                    for ref in self.reusable
                )
                alternative = fit_index(rows, room - max(57, reserve), False, size_entry, wide_entry)
                if alternative[2] == len(rows):
                    columns, tail, consumed, height = alternative
            pending = rows[consumed:]
            left = room - height - (21 if pending or extra else 0)
        else:
            if not canfit:
                room -= 21
            chosen = []
            left = room
            for r, h in zip(rows, dims):
                if h <= left:
                    chosen.append((r, h))
                    left -= h
                else:
                    pending.append(r)
        pending += extra
        if measure_only:
            return len(pending)
        mode = "index" if index else ["list", "slim", "standard", "spacious"][cards]
        self.roles[-1]["front_mode"] = mode
        self.titlebar(
            x,
            y,
            w,
            "PRIMITIVES",
            (
                "Excerpts    /    Select a P number for the full rule"
                if index
                else "Full rules in the appendix"
            )
            if rows and "primitives" in self.modules
            else ("Excerpts" if index else ""),
        )
        u = y + 22
        if index:
            start = u
            for j, col in enumerate(columns):
                a = x + j * w / 2 + 3
                v = start
                for pos, (r, (h, excerpt, head)) in enumerate(col):
                    if pos:
                        self.line(a, v - 3, a + w / 2 - 9, v - 3, 0.65, 0.42)
                    self.tag(a, v, r["ref"])
                    self.paragraph("<b>" + escape(r["name"]) + "</b>", a + 29, v + 0.4, w / 2 - 37, 9.8, 11.6)
                    self.plain(excerpt, a, v + head, w / 2 - 10, 9.2, 10)
                    self.placed.append(dict(r, page=self.page, panel=self.panel, area="front"))
                    v += h
                u = max(u, v)
            if columns[1]:
                self.line(x + w / 2 - 1.5, start + 1, x + w / 2 - 1.5, u - 5, 0.59, 0.42)
            if tail:
                r, (ht, html) = tail
                self.line(x + 3, u - 3, x + w - 3, u - 3, 0.65, 0.42)
                self.tag(x + 3, u, r["ref"])
                self.paragraph(html, x + 32, u, w - 37, 9.2, 10.4)
                self.placed.append(dict(r, page=self.page, panel=self.panel, area="front"))
                u += ht
            assert abs(u - start - height) < 0.01
        else:
            for i, (r, h) in enumerate(chosen):
                block(r, w, cards, True, x, u)
                u += h
                if not cards and i + 1 < len(chosen):
                    self.line(x + 2, u - 3, x + w - 2, u - 3, 0.67, 0.4)
        if "compositions" in self.modules and self.reusable and left > 55:
            ids = [self.byid[i] for i in sorted(self.reusable)]
            fits = []
            for e in ids:
                ht = self.plain(e["name"], 0, 0, w - 36, 10, 12, False) + 5
                if ht + 23 > left:
                    break
                fits.append((e, ht))
                left -= ht
            if fits:
                self.titlebar(x, u + 4, w, "REUSABLE EFFECTS", "See compositions for full text")
                u += 25
                left -= 25
                for e, h in fits:
                    self.tag(x, u, e["ref"])
                    self.plain(e["name"], x + 32, u, w - 36, 10, 12)
                    u += h
        if left > 59 and not pending:
            self.titlebar(x, u + 5, w, "FIELD NOTES")
            for pos in range(int(u + 29), int(u + left) - 15, 18):
                self.write(x + 2, pos, w - 6, 14, "field_notes")
        if pending:
            self.strap(x, cy - 21, w, 16)
            self.text(
                str(len(pending))
                + (" more rule" if len(pending) == 1 else " more rules")
                + "   /   Continue on page "
                + ("3" if self.has_guide else "2"),
                x + 9,
                cy - 17,
                8.4,
                "Head",
                1,
            )
        return pending

    def front_portrait(self, density):
        self.begin("front", density.upper() + " / CHARACTER FRONT")
        self.roles[-1]["density"] = density
        self.summary()
        self.legend(36, 67, 523)
        pending = self.quick(density)
        self.scaling(684, compact=True)
        self.lower(797)
        self.end()
        if self.has_guide:
            self.begin("guide", "THE CHARACTER AT A GLANCE")
            self.c.doForm("CharacterGuide")
            self.end()
        self.flow_continuations(
            self.make_queue(pending, True), "primitive continuation", "PRIMITIVES / CONTINUED", True
        )

    def sections(self, record):
        """Keep child text in reading order. IDs come from the pin-aware resolver."""
        result = []
        visited = set()

        def visit(r):
            if r["ref"] in visited:
                return
            visited.add(r["ref"])
            ids = r.get("refs", [])
            data = r["body"]
            if r.get("entity_kind") == "capability":
                data = data.partition("\n")[2]
            if ids and data.startswith("Owned references: "):
                data = data.partition("\n")[2]
            result.append((r, ids, data))
            for id in ids:
                if id in self.byid:
                    visit(self.byid[id])

        visit(record)
        return result

    def composition_pages(self):
        caps = self.groups["capabilities"]
        self.byitem = defaultdict(list)
        for r in caps:
            for o in r.get("owners", []):
                if o.startswith("I"):
                    self.byitem[o.split(" / ")[0]].append(r)
        if "compositions" not in self.modules:
            return
        main = [
            r
            for r in caps
            if "Character" in r.get("owners", []) or not any(r in items for items in self.byitem.values())
        ]
        if "inventory" not in self.modules:
            main = caps
        embedded = {p["ref"] for c in caps for p, _, _ in self.sections(c)[1:]}
        extra = [r for key, r in self.byid.items() if key not in embedded]
        self.combine = False
        if main + extra and not self.landscape and "primitives" in self.modules:
            w = (self.right - self.left - 15) / 2
            # A short set of compositions and the whole primitive library may share a spread.
            prim = self.groups["full_rules"]

            def cost(row):
                return sum(t[-1] for t in self.prepare(row, w)) + 6

            left = sum(cost(r) for r in main + extra)
            heights = [cost(r) for r in prim]
            right = sum(heights)
            candidates = []
            if left + right <= 2 * (self.height - 212):
                for i, h in enumerate(heights):
                    la = left + (27 if i else 0)
                    if max(la, right) <= self.height - 212:
                        candidates.append((abs(la - right), i))
                    left += h
                    right -= h
            self.combine = bool(candidates)
            if candidates:
                split = min(candidates)[1]
            if self.combine:
                self.begin("capabilities and effects", "FULL REFERENCE")
                self.section_header("CAPABILITIES   /   EFFECTS   /   PRIMITIVES")
                for i, (group, role, label) in enumerate(
                    [
                        (main + extra + prim[:split], "capabilities and effects", "CAPABILITIES & EFFECTS"),
                        (
                            prim[split:],
                            "full authored rules",
                            "PRIMITIVES" if not split else "PRIMITIVES   /   CONTINUED",
                        ),
                    ]
                ):
                    a = self.left + i * (w + 15)
                    y = 155
                    self.titlebar(a, 129, w, label)
                    for j, r in enumerate(group):
                        if not i and j == len(main + extra):
                            role = "full authored rules"
                            self.titlebar(a, y + 3, w, "PRIMITIVES")
                            y += 27
                        elif j:
                            self.line(a, y - 4, a + w, y - 4, 0.6, 0.45)
                        y = self.place_parts(a, y, w, self.prepare(r, w), role) + 6
                    if y + 75 < self.height - 55:
                        self.titlebar(a, y + 7, w, "TABLE NOTES")
                        for z in range(int(y + 33), int(self.height - 70), 20):
                            self.write(a + 3, z, w - 6, 16, "table_notes")
                self.end()
                return
        self.reference(main + extra, "capabilities and effects", "CAPABILITIES   /   EFFECTS")

    def highlight(self, html):
        ink = "#a34316" if self.color_edition else "#222222"
        return f'<font color="{ink}"><b>{html}</b></font>'

    def section_header(self, title):
        if self.roles[-1]["role"] == "full authored rules" or (
            self.combine and self.roles[-1]["role"] == "capabilities and effects"
        ):
            hint = "No condition shown = none recorded."
            if not self.landscape:
                hint = "Mechanical rules appear in bold.   /   " + hint
            room = self.right - self.left - measure(hint, "Body", 8.8) - 20
            self.text(self.one_line(self.hero, room, "Body", 9.2), self.left + 4, 85, 9.2, "Body")
            self.text(hint, self.right - 4, 85, 8.8, "Body", 0.18, "right")
            self.band(title, self.left, 101, self.right - self.left, True)
            return 126
        return super().section_header(title)

    def compact_parts(self, r):
        """Suppress repeated prose only if the children literally reproduce the parent."""
        if r.get("sections"):
            parts = r["sections"]
            bits = []
            for sec in parts:
                txt = markdown_html(sec["text"])
                if sec["kind"] == "mechanical":
                    if sec["text"] == "Table-resolved rule" and len(parts) > 1:
                        continue
                    txt = self.highlight(txt)
                elif sec["kind"] == "account":
                    txt = '<font name="Head" size="7.6">' + txt + "</font><br/>"
                elif sec.get("label") and sec["kind"] != "narrative":
                    txt = "<b>" + escape(sec["label"]) + "</b> " + txt
                bits.append(txt)
            return [(r, [], "  ".join(bits))]
        chunks = self.sections(r)
        parent = chunks[0]
        out = []
        for i, (piece, ids, body) in enumerate(chunks):
            html = markdown_html(body)
            rule = piece.get("mechanic") or ""
            if rule and body.startswith(rule):
                html = self.highlight(markdown_html(rule)) + " " + markdown_html(body[len(rule) :].lstrip())
            if (
                i
                and body
                and rule == parent[0].get("mechanic", "")
                and " ".join(body.split()) == " ".join(parent[2].split())
            ):
                html = ""
            out.append((piece, ids, html))
        return out

    def prepare(self, r, width):
        chunks = []
        parts = self.compact_parts(r)
        for j, (part, ids, body) in enumerate(parts):
            indent = 9 if j else 0
            ref = part["ref"]
            tag = max(24, measure(ref, "Head", 7.4) + 9)
            span = width - indent - tag - 5 - (14 if self.media(part) else 0)
            note = "  /  ".join(ids)
            if ref.startswith("C"):
                note = ("Capability  /  " + note).rstrip(" /")
            if ref.startswith("E"):
                note = (("Effect above  /  " if not body and j else "Effect  /  ") + note).rstrip(" /")
            if ref in self.reusable:
                note = ("Reusable  /  " + note).rstrip(" /")
            if part.get("owners") and len(part["owners"]) > 1:
                note = "   /   ".join(
                    [note] + [k.split(" / ")[0] for k in part["owners"] if k != "Character"]
                ).strip(" /")
            name = "" if part.get("label_only") else "<b>" + escape(part["name"]) + "</b>"
            if part.get("identifier"):
                name += ('   ' if name else '') + '<font name="Head" size="8.6">' + escape(part["identifier"]) + "</font>"
            if note:
                name += '   <font name="Head" size="7.15">' + escape(note) + "</font>"
            size = 9.2
            leading = 9.95 if getattr(self, "tight", False) else 10.45
            head = max(12, self.paragraph(name, 0, 0, span, size + 1, 11.3, False))
            ht = self.paragraph(body, 0, 0, width - indent - 1, size, leading, False) if body else 0
            gap = 1 if leading < 10 else (2 if j + 1 == len(parts) else 3)
            chunks.append((part, indent, name, tag, head, body, size, leading, head + ht + gap))
        return chunks

    def place_parts(self, x, y, width, chunks, role):
        for r, ind, name, tag, head, body, sz, leading, h in chunks:
            self.placed.append(dict(r, page=self.page, panel=self.panel, area=role))
            a = x + ind
            if ind:
                self.line(x + 2, y + 2, x + 2, y + h - 3, 0.48, 0.7)
            self.tag(a, y, r["ref"])
            icon = self.media(r)
            offset = 14 if icon else 0
            if icon:
                self.paint_media(icon, a + tag + 4, y + 0.4, 10.6, 10.6, "entity_icon")
            self.paragraph(name, a + tag + 5 + offset, y + 0.2, width - ind - tag - 5 - offset, sz + 1, 11.3)
            if body:
                self.paragraph(body, a, y + head + 1, width - ind - 1, sz, leading)
            if body or r.get("inline_body"):
                seg = self.texts[-1]
                self.segments.append(
                    dict(
                        page=self.page,
                        panel=self.panel,
                        ref=r["ref"],
                        name=r["name"],
                        area=role,
                        continued=False,
                        text=seg["text"],
                        box=seg["box"],
                    )
                )
            y += h
        return y

    def reference(self, records, role, title):
        # A single oversized composition must be able to split at line boundaries.
        parts = [piece for record in records for piece, _, _ in self.sections(record)]
        super().supporting_section(parts, role, title)

    def item_layout(self, r, w):
        inner = w - 24
        label = self.plain(r["name"], 0, 0, inner - 40, 13.2, 14.4, False)
        head = max(35, label + 12)
        elements = []
        for para in re.split(r"\n(?=I\d+\.P\d+ / )", r["body"].partition("\n")[2]):
            if not para:
                continue
            if re.match(r"I\d+\.P\d+ / ", para):
                title, sep, desc = para.partition(": ")
                html = "<b>" + escape(title + sep) + "</b>" + markdown_html(desc)
            else:
                html = markdown_html(para)
            elements.append((html, self.paragraph(html, 0, 0, inner, 9.45, 11.1, False) + 5))
        groups = [self.prepare(c, inner) for c in self.byitem[r["ref"]]]
        height = (
            30 + head + 30 + sum(k[1] for k in elements) + sum(sum(p[-1] for p in g) + 8 for g in groups) + 30
        )
        if not groups and sum(h for _, h in elements) <= 40 and label <= 15 and not self.media(r):
            return r, 0, elements, groups, 83 + sum(h for _, h in elements)
        return r, head, elements, groups, max(148, height)

    def item_draw(self, x, y, w, height, plan):
        r, head, text, groups, minimum = plan
        self.placed.append(dict(r, page=self.page, panel=self.panel, area="item rules"))
        self.molding(x, y, w, height, 0.991)
        self.strap(x + 5, y + 5, w - 10, 17)
        self.text(r["ref"], x + 14, y + 9.4, 8.35, "Head", 1)
        self.text("EQUIPPED" if r["equipped"] else "CARRIED", x + w - 15, y + 9.4, 7.65, "Head", 1, "right")
        a = x + 12
        span = w - 24
        u = y + 26
        if head == 0:
            self.text(r["name"], a, u + 2, 11.3, "Bold")
            self.text("×" + value(r["quantity"]), a + span, u + 2, 10.3, "Head", 0.1, "right")
            info = "    /    ".join(
                label + "  " + value(r[k])
                for k, label in [("load", "Load"), ("slots", "Slots"), ("item_bu", "BU")]
            )
            self.text(info, a, u + 18, 9.3, "Head")
            u += 32
            self.line(a, u - 3, a + span, u - 3, 0.6, 0.4)
            for html, h in text:
                self.paragraph(html, a, u, span, 9.45, 11.1)
                u += h
            self.text("STATE", a, y + height - 16, 6.7, "Head")
            self.write(a + 31, y + height - 17, span - 31, 10, "item_state")
            return
        media = self.media(r)
        if media:
            # Small, original 64 px icons cannot fill a 29 pt cell at 300 ppi.
            size = min(29, min(media["size"]) * 72 / 300)
            if size < 27:
                self.seal(a + 14.5, u + 14.5, 14)
            inset = (29 - size) / 2
            self.paint_media(media, a + inset, u + inset, size, size, "item")
        else:
            self.seal(a + 14, u + 15, 14)
            self.text("×" + value(r.get("quantity")), a + 14, u + 10, 9.2, "Head", 0.1, "center")
        self.plain(r["name"], a + 40, u + 6, span - 40, 13.2, 14.4)
        u += head
        self.line(a, u, a + span, u, 0.44, 0.53)
        for k, (label, key) in enumerate(
            [("QTY", "quantity"), ("LOAD", "load"), ("SLOTS", "slots"), ("ITEM BU", "item_bu")]
        ):
            xx = a + (k + 0.5) * span / 4
            self.text(label, xx, u + 3, 6.65, "Head", 0.2, "center")
            self.text(value(r[key]), xx, u + 12, 10.2, "Bold", 0.04, "center")
            if k:
                self.line(xx - span / 8, u + 4, xx - span / 8, u + 22, 0.65, 0.38)
        self.line(a, u + 25, a + span, u + 25, 0.44, 0.53)
        u += 33
        for html, h in text:
            self.paragraph(html, a, u, span, 9.45, 11.1)
            u += h
        for group in groups:
            self.line(a, u + 1, a + span, u + 1, 0.55, 0.44)
            u = self.place_parts(a, u + 6, span, group, "item rules")
        v = y + height - 21
        self.text("HOLDER", a, v, 6.8, "Head", 0.24)
        self.write(a + 35, v, span * 0.42 - 35, 10, "holder")
        self.text("STATE", a + span * 0.45, v, 6.8, "Head", 0.24)
        self.write(a + span * 0.45 + 31, v, span * 0.55 - 31, 10, "item_state")
