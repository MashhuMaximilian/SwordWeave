"""Fit entries in reference order, reading down then across. Heights are in points."""


def fit_index(rows, room, reserve_notice, measure, wide):
    from functools import lru_cache

    @lru_cache(None)
    def cell(i, lines):
        return measure(rows[i], lines)

    # Calculate the longest prefix that fits both columns. A wide last entry can
    # absorb an odd record at the bottom, avoiding a continuation just for it.
    prefix = [0.0]
    for i in range(len(rows)):
        prefix.append(prefix[-1] + cell(i, 2)[0])
        if prefix[-1] > 2 * room + 50:
            break

    def plan(n, tail):
        m = n - int(tail)
        last = (rows[n - 1], wide(rows[n - 1])) if tail else None
        available = room - (21 if reserve_notice or n < len(rows) else 0) - (last[1][0] if last else 0)
        cuts = [k for k in range(m + 1) if max(prefix[k], prefix[m] - prefix[k]) <= available]
        if not cuts:
            return

        # Compare contiguous breaks with the actual expanded descriptions.
        def score(plan):
            columns, _, _, _ = plan
            sizes = [sum(c[0] for _, c in col) for col in columns]
            return (
                sum(sizes) - abs(sizes[0] - sizes[1]) * 0.35,
                sum(len(c[1]) for col in columns for _, c in col),
            )

        candidates = sorted(cuts, key=lambda k: abs(prefix[m] - 2 * prefix[k]))[:6]
        return max((expand(n, last, available, k, m) for k in candidates), key=score)

    def expand(n, last, available, cut, m):
        columns = []
        heights = []
        for start, end in ((0, cut), (cut, m)):
            cells = [cell(i, 2) for i in range(start, end)]
            height = sum(c[0] for c in cells)
            # Spend spare lines on incomplete entries. Finish short rules first.
            for lines in range(3, 10):
                if available - height < 9.99:
                    break
                options = []
                for pos, prev in enumerate(cells):
                    if not prev[1].endswith("..."):
                        continue
                    nxt = cell(start + pos, lines)
                    if len(nxt[1]) > len(prev[1]):
                        options.append((nxt[1].endswith("..."), prev[0], pos, nxt))
                for _, _, pos, nxt in sorted(options):
                    delta = nxt[0] - cells[pos][0]
                    if height + delta <= available:
                        cells[pos] = nxt
                        height += delta
            columns.append(list(zip(rows[start:end], cells)))
            heights.append(height)
        return columns, last, n, max(heights) + (last[1][0] if last else 0)

    for n in range(len(prefix) - 1, 0, -1):
        choice = plan(n, False)
        if choice:
            return choice
        if n > 2 and n == len(rows):
            choice = plan(n, True)
            if choice:
                return choice
    return [[], []], None, 0, 0
