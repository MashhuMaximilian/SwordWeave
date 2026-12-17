"""Measure the actual type, then choose a column width independently for each panel."""

from functools import lru_cache
from xml.sax.saxutils import escape

from .reference_pages import label_list, measure
from .renderer import (
    DICE,
    DISTANCES,
    GROUPS,
    RANGES,
    number,
    training_level,
)


def balance(heights, count):
    """Split in reading order. Minimize the tallest stack, then the ragged edge."""
    start = [0]
    for h in heights:
        start.append(start[-1] + h)

    @lru_cache(None)
    def split(n, k):
        if k == 1:
            return (start[n], start[n] ** 2, (n,))

        def option(i):
            high, sq, cuts = split(i, k - 1)
            h = start[n] - start[i]
            return (max(h, high), sq + h * h, cuts + (n,))

        return min(option(i) for i in range(k - 1, n))

    return split(len(heights), count)


class AdaptiveColumns:
    def rows_land(self):
        step = (self.sw + 5) / 3
        for j, (att, ps) in enumerate(GROUPS):
            x = 36 + j * step
            y = 175
            k = att.lower()
            w = step - 5
            trained = k == str(self.character.get("attrProficient") or "").lower()
            self.molding(x, y, w, 97, 0.967 if trained else 1)
            self.seal(x + 18, y + 20, 13.4)
            self.attribute_value(att, x + 18, y + 20, 13.4, 11.3)
            self.strap(x + 34, y + 5, w - 39, 13)
            self.text(att.upper(), x + 39, y + 8.1, 7.3, "Head", 1)
            if trained:
                self.text("PROF.", x + w - 10, y + 8.8, 5.9, "Head", 1, "right")
            atk = self.attack_score(k)
            for i, (tag, n) in enumerate([("SAVE", self.stats["saves"][k]), ("ATK", atk)]):
                if tag == "ATK" and n is None:
                    continue
                a = x + 34 + 38 * i
                self.text(tag, a, y + 24, 6.1, "Head")
                self.text(
                    number(n, True),
                    a + 34,
                    y + 22,
                    9.3 if trained else 8.6,
                    "Bold" if trained else "Body",
                    0.1,
                    "right",
                )
            ids = (
                self.sources[k]
                + self.sources[k + "_save"]
                + self.sources["attack"]
                + self.sources[k + "_attack"]
            )
            self.line(x + 6, y + 36, x + w - 6, y + 36, 0.63, 0.4)
            if ids:
                self.text(label_list(ids, w - 12, 6.2), x + 6, y + 38, 6.2, "Head")
            for i, p in enumerate(ps):
                row = self.practices[p]
                v = y + 47 + i * (11.7 if len(ps) == 4 else 14)
                self.practice_mark(x + 8, v + 4, p, training_level(row, self.stats["pb"]))
                state = (
                    (self.character.get("pdfDerived") or {})
                    .get("rollMarkers", {})
                    .get("skill_practice_check." + p, {})
                )
                dense = bool(state.get("netAdvantage")) and any(
                    state.get(k) is not None for k in ("floor", "ceiling")
                )
                score = self.displayed_practice(row)
                end = x + (68 if dense else 78)
                sz = min(
                    8.9, (end - x - 15 - measure(score, "Bold", 8.6)) * 8.9 / measure(p.title(), "Body", 8.9)
                )
                self.text(p.title(), x + 13, v, sz, "Body")
                self.text(score, end, v, 8.6, "Bold", 0.1, "right")
                before = len(self.roll_annotations)
                self.axis_marks("skill_practice_check." + p, end + 2, v + 7, x + w - end - 6, 5.8)
                if self.sources[p] and before == len(self.roll_annotations):
                    self.text(
                        label_list(self.sources[p], w - (end - x) - 8, 6.7),
                        x + w - 5,
                        v + 1,
                        6.7,
                        "Head",
                        0.12,
                        "right",
                    )

    def land_access(self):
        w = self.sw
        x = 36
        y = 278
        owned = any(self.grants["INTENSITY_DICE"].values())
        self.titlebar(
            x,
            y,
            w,
            "OWNED ACCESS",
            f"Eligible hit    /    {self.stats['pb']} dice (PB)" if owned else "Check die access",
        )
        self.molding(x, 299, w, 106, 0.995)
        mid = x + 166
        self.line(mid, 304, mid, 368, 0.64, 0.45)

        def label(t, a, v, b):
            self.text(t, a, v, 7.2, "Head")
            self.line(a + measure(t, "Head", 7.2) + 6, v + 4, b, v + 4, 0.62, 0.42)

        def tick(a, v, t, key, dx):
            ids = self.grants[key][t]
            self.practice_mark(a, v + 4, key, 1 if ids else 0)
            self.text(t, a + 7, v, 8.8, "Bold" if ids else "Body", 0.1 if ids else 0.28)
            if ids:
                self.text(ids[0] + ("+" if len(ids) > 1 else ""), a + dx, v + 1, 6.6, "Head", 0.1, "right")

        label("VERB TIERS", x + 8, 304, mid - 7)
        for i, v in enumerate(["I", "II", "III", "IV"]):
            tick(x + 10 + 38 * i, 315, v, "VERB_TIER", 31)
        label("OUTPUT DICE", x + 8, 330, mid - 7)
        for i, v in enumerate(DICE[1:]):
            tick(x + 10 + 51 * (i % 3), 342 + (i // 3) * 13, v, "INTENSITY_DICE", 42)
        label("DOMAINS", mid + 8, 304, self.right - 8)
        domains = [(t, ids) for t, ids in self.grants["DOMAIN"].items() if ids]
        if not domains:
            self.text("No domain recorded", mid + 8, 320, 9.5, "Body", 0.26)
        step = min(13, 54 / max(1, len(domains)))
        for i, (name, ids) in enumerate(domains[: 4 if len(domains) > 5 else 5]):
            v = 314 + i * step
            self.text(label_list(ids, 25, 7.2), mid + 8, v + 1, 7.2, "Head")
            self.text(self.one_line(name, 145, "Body", 9.4), mid + 34, v, 9.4, "Body")
        if len(domains) > 5:
            self.text(
                "More in full rules" if "primitives" in self.modules else "More domains omitted",
                self.right - 10,
                359,
                7,
                "Head",
                0.1,
                "right",
            )
        label("RANGE   /   TABLE SCALE", x + 8, 370, self.right - 8)
        for i, t in enumerate(RANGES):
            a = x + 11 + i * 57
            tick(a, 381, t, "RANGE", 49)
            self.text(DISTANCES[i], a + 7, 392, 7.8, "Body", 0.24)

    def plan(self, records, counts, measure_one, first, full, gap, base_gap=9):
        """Find a short packing while keeping IDs in order and cards whole."""
        n = len(records)
        if n > 300:
            return None  # bounded work for imported catalogues

        @lru_cache(None)
        def spec(i, cols):
            width = (self.sw + gap) / cols - gap
            plan, h = measure_one(records[i], width)
            return (plan, h + base_gap)

        @lru_cache(None)
        def solve(i, space):
            if i >= n:
                return 0, ()
            result = (float("inf"), ())
            for cols in counts:
                used = 0
                count = 1
                end = i
                heights = []
                while end < n:
                    data, h = spec(end, cols)
                    if h > space:
                        break
                    if used + h > space:
                        if count == cols:
                            break
                        count += 1
                        used = 0
                    used += h
                    heights.append(h)
                    end += 1
                if end - i < cols:
                    continue
                high, _, stops = balance(heights, cols)
                score, rest = solve(end, full)
                if score == float("inf"):
                    continue
                wrap = sum(h - spec(j, counts[0])[1] for j, h in enumerate(heights, i))
                # Prefer short panels without forcing long prose through narrow columns.
                cost = 10000 + score + high + max(0, wrap) * 0.25 + cols * 18
                bands = []
                a = i
                for stop in stops:
                    bands.append([spec(j, cols) for j in range(a, i + stop)])
                    a = i + stop
                if cost < result[0]:
                    result = (cost, (bands,) + rest)
            if space != full:
                score, rest = solve(i, full)
                if score + 10000 + space < result[0]:
                    return score + 10000 + space, (None,) + rest
            return result

        score, plans = solve(0, first)
        return plans if score != float("inf") else None

    def reference(self, records, role, title):
        if not records:
            return
        inline = False

        def size(r, w):
            c = self.prepare(r, w)
            if inline and len(c) == 1:
                part, indent, name, tag, head, body, sz, lead, h = c[0]
                span = w - tag - 6 - (14 if self.media(part) else 0)
                joined = name + '   <font size="9.2">' + body + "</font>"
                if body and self.paragraph(joined, 0, 0, span, 10.2, 11.3, False) <= 11.31:
                    c = [(dict(part, inline_body=True), indent, joined, tag, head, "", sz, lead, 13.4)]
            return c, sum(p[-1] for p in c)

        cols = (1, 2) if self.landscape else (2, 3)
        room = self.height - 179
        normal = self.front_density == "normal"
        plans = self.plan(records, cols, size, room, room, 12, 5.6 if normal else 4)
        line_offset = 3.5
        if not plans or len(plans) > 1:
            self.tight = True
            try:
                trial = self.plan(records, cols, size, room, room, 12, 2.5)
            finally:
                self.tight = False
            if trial and (not plans or len(trial) < len(plans)):
                plans = trial
                line_offset = 1.45
        if role == "full authored rules" and plans and len(plans) > 1:
            inline = True
            self.tight = True
            try:
                trial = self.plan(records, cols, size, room, room, 12, 3.2)
            finally:
                self.tight = False
            if trial and len(trial) < len(plans):
                plans = trial
                line_offset = 1.8
        if not plans:
            return super().reference(records, role, title)
        for idx, bands in enumerate(plans):
            self.begin(role, title)
            self.section_header(title)
            self.roles[-1]["columns"] = len(bands)
            w = (self.sw + 12) / len(bands) - 12
            bottom = 0
            for col, stack in enumerate(bands):
                x = self.left + col * (w + 12)
                v = 127
                for j, (c, h) in enumerate(stack):
                    if j:
                        self.line(x, v - line_offset, x + w, v - line_offset, 0.62, 0.45)
                    self.place_parts(x, v, w, c, role)
                    v += h
                bottom = max(bottom, v)
            for i in range(1, len(bands)):
                a = self.left + i * (w + 12) - 6
                self.line(a, 127, a, bottom - 5, 0.6, 0.43)
            if idx + 1 < len(plans):
                nr = plans[idx + 1][0][0][0][0][0]["ref"]
                self.text("Next    /    " + nr, self.right - 5, self.height - 55, 7.8, "Head", 0.1, "right")
            elif bottom < self.height - 122:
                self.titlebar(36, bottom + 1, self.sw, "TABLE NOTES")
                for yy in range(int(bottom + 25), int(self.height - 64), 18):
                    self.write(39, yy, self.sw - 6, 14, "table_notes")
            self.end()

    def sized_item(self, r, w):
        data = super().item_layout(r, w)
        _, _, text, groups, _ = data
        if groups or self.media(r):
            return ("rich", data), data[-1]
        title = "<b>" + escape(r["name"]) + "</b>"
        head = max(12, self.paragraph(title, 0, 0, w - 55, 10.6, 11.8, False))
        paragraphs = [(html, self.paragraph(html, 0, 0, w - 16, 9.3, 10.8, False)) for html, _ in text]
        length = sum(h for _, h in paragraphs) + max(0, len(paragraphs) - 1) * 3
        meta = "   /   ".join(
            label + " " + number(r[key])
            for label, key in [("Load", "load"), ("Slots", "slots"), ("BU", "item_bu")]
        )
        kind = "small" if length <= 22 else "standard"
        return (kind, (r, title, head, paragraphs, meta)), head + length + (35 if kind == "small" else 49)

    def draw_item(self, x, y, w, h, card):
        mode, data = card
        if mode == "rich":
            self.item_draw(x, y, w, h, data)
            return
        r, title, head, paragraphs, meta = data
        self.placed.append(dict(r, page=self.page, panel=self.panel, area="item rules"))
        self.molding(x, y, w, h, 0.964 if r["equipped"] else 0.995)
        self.tag(x + 6, y + 5, r["ref"])
        self.paragraph(title, x + 34, y + 5, w - 55, 10.6, 11.8)
        self.text("×" + number(r["quantity"]), x + w - 6, y + 6, 8.7, "Head", 0.12, "right")
        v = y + head + 8
        self.text(meta, x + 7, v, 7.6, "Head")
        self.text("EQUIPPED" if r["equipped"] else "CARRIED", x + w - 7, v + 0.4, 6.65, "Head", 0.15, "right")
        self.line(x + 7, v + 11, x + w - 7, v + 11, 0.63, 0.4)
        v += 14
        for html, ht in paragraphs:
            self.paragraph(html, x + 8, v, w - 16, 9.3, 10.8)
            v += ht + 3
        if mode == "small":
            self.text("STATE", x + 8, y + h - 11, 6.2, "Head", 0.25)
            self.write(x + 33, y + h - 13, w - 40, 9, "item_state")
        else:
            for j, label in enumerate(["HOLDER", "STATE"]):
                a = x + 8 + j * (w - 10) / 2
                self.text(label, a, y + h - 17, 6.3, "Head", 0.2)
                self.write(a + 29, y + h - 19, (w - 10) / 2 - 36, 11, "item_" + label.lower())

    def overflow_inventory(self):
        # The unrestricted legacy flow splits long descriptions across pages.
        # Attached capabilities normally live in the adaptive cards.
        super().equipment_pages()
        attached = [
            cap for cap in self.groups["capabilities"] if any(cap in rows for rows in self.byitem.values())
        ]
        self.reference(attached, "item capabilities", "EQUIPMENT / ATTACHED RULES")

    def equipment_pages(self):
        items = self.groups["items"]
        if not items:
            return
        if len(items) > 300:
            return self.overflow_inventory()
        x = 36
        w = self.sw
        cols = (1, 2) if self.landscape else (1, 2, 3)
        s = self.stats
        budget = self.character.get("buBalance") or {}

        def row(r, ww):
            span = min(32, ww * 0.111)
            textw = ww - 39 - span * 4
            height = self.plain(r["name"], 0, 0, textw, 9.4, 11, False)
            return (r, span, textw), max(17, height + 6)

        # The printed list stays wide for a few items. A further column must
        # save enough height to offset the shorter name field.
        def choose():
            candidates = []
            for n in cols:
                if n > len(items):
                    continue
                ww = (w + 12) / n - 12
                rows = [row(r, ww) for r in items]
                height, _, ends = balance([h for p, h in rows], n)
                if height > self.height - 238:
                    continue
                penalty = sum(max(0, h - 17) for p, h in rows) * 0.55
                score = height + penalty + (35 if self.front_density == "normal" else 24) * (n - 1)
                candidates.append((score, ww, rows, height, ends))
            return min(candidates, key=lambda v: v[0]) if candidates else None

        choice = choose()
        if not choice:
            return self.overflow_inventory()
        _, ww, rows, tall, ends = choice
        y = 189 + tall + 10
        first = self.height - 50 - y - 24
        plans = self.plan(
            items,
            cols,
            self.sized_item,
            first,
            self.height - 177,
            9,
            7 if self.front_density == "normal" else 5,
        )
        if plans is None:
            return self.overflow_inventory()
        self.begin("equipment", "Inventory")
        self.section_header("INVENTORY   /   EQUIPPED & CARRIED")
        self.roles[-1]["columns"] = len(ends)
        for j, (t, k, cap) in enumerate(
            [
                ("EQUIPPED", "equippedSlotsUsed", "slotCapacity"),
                ("LOAD", "currentLoad", "carryCapacity"),
                ("ITEM BU", None, None),
            ]
        ):
            a = x + j * (w + 7) / 3
            size = (w + 7) / 3 - 7
            self.molding(a, 126, size, 29, 0.968)
            self.text(t, a + 7, 134, 7.1, "Head")
            val = number(s[k]) + " / " + number(s[cap]) if cap else number(budget.get("itemBuSpent"))
            self.text(val, a + size - 7, 132, 10.4, "Head", 0.1, "right")
            if cap and s[cap] and s[k] is not None:
                self.line(a + 7, 149, a + size - 7, 149, 0.74, 0.57)
                self.line(a + 7, 149, a + 7 + min(1, s[k] / s[cap]) * (size - 14), 149, 0.27, 1.3)
        self.text("Shaded rows mark equipped items.", x + 2, 160, 8.4, "Body")
        self.text(
            f"{len(items)} entries   /   {sum(r['quantity'] for r in items)} units",
            self.right - 1,
            160,
            8.4,
            "Bold",
            0.15,
            "right",
        )
        start = 0
        for j, stop in enumerate(ends):
            a = x + j * (ww + 12)
            v = 189
            span = rows[start][0][1]
            centers = [a + ww - span * (3.5 - i) for i in range(4)]
            self.text("ITEM    /    COPY", a + 3, 175, 7, "Head")
            for pos, tag in zip(centers, ["QTY", "LOAD", "SLOT", "BU"]):
                self.text(tag, pos, 175, 6.35, "Head", 0.18, "center")
            self.line(a, 185, a + ww, 185, 0.46, 0.5)
            if j:
                self.line(a - 6, 174, a - 6, y - 11, 0.62, 0.44)
            for (r, _, textw), ht in rows[start:stop]:
                if r["equipped"]:
                    self.rect(a, v, ww, ht - 1, 0.93)
                self.tag(a + 1, v + 2, r["ref"])
                self.plain(r["name"], a + 30, v + 3, textw, 9.4, 11)
                for pos, key in zip(centers, ["quantity", "load", "slots", "item_bu"]):
                    self.text(number(r[key]), pos, v + 3, 9.2, "Bold", 0.06, "center")
                self.line(a, v + ht - 1, a + ww, v + ht - 1, 0.7, 0.35)
                v += ht
            start = stop
        for index, bands in enumerate(plans):
            if index:
                self.begin("item rules", "Item descriptions")
                self.section_header("ITEMS   /   DESCRIPTION & ATTACHED RULES")
                y = 127
            elif bands:
                self.titlebar(x, y, w, "ITEM DETAILS", "Full rules and condition")
                y += 24
            if bands:
                self.roles[-1]["cards"] = sum(map(len, bands))
                self.roles[-1]["card_cols"] = len(bands)
                width = (w + 9) / len(bands) - 9
                bottom = y
                for j, stack in enumerate(bands):
                    v = y
                    a = x + j * (width + 9)
                    for card, h in stack:
                        self.draw_item(a, v, width, h - (7 if self.front_density == "normal" else 5), card)
                        v += h
                    bottom = max(bottom, v)
                y = bottom
            if y + 76 < self.height - 50:
                self.titlebar(x, y + 3, w, "EQUIPMENT NOTES", "Holder, repairs or change in quantity")
                for v in range(int(y + 27), int(self.height - 64), 19):
                    self.write(x + 4, v, w - 8, 15, "equipment_notes")
            self.end()
