import { describe, expect, it, vi } from "vitest";
import { requiredVersionNumbers, reconstructHistory } from "../version-history";
import { redactHistoricalPayloads } from "../redact-historical-payloads";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/lib/monsters/visibility", () => ({ readableMonsterComponents: read }));
const full = (n: number) => ({ versionNumber: n, deltaKind: "FULL" as const, snapshot: { name: `Version ${n}` } });
const delta = (n: number) => ({ versionNumber: n, deltaKind: "DELTA" as const,
  snapshot: { name: { value: `Version ${n}`, __prev: `Version ${n - 1}` } } });

describe("explicit history reads", () => {
  it("uses only the nearest base, sharing overlapping chains and skipping newer rows", () => {
    const history = Array.from({ length: 1000 }, (_, i) => i % 10 === 0 ? full(i + 1) : delta(i + 1));
    expect(requiredVersionNumbers(history, new Set())).toEqual(new Set());
    const wanted = new Set([697, 694]);
    const read = requiredVersionNumbers(history, wanted)!;
    expect([...read]).toEqual([697, 696, 695, 694, 693, 692, 691]);
    const result = reconstructHistory(history.filter(row => read.has(row.versionNumber)), wanted)!;
    expect([...result]).toEqual([[694, { name: "Version 694" }], [697, { name: "Version 697" }]]);
    expect(requiredVersionNumbers(history, new Set([1, 991]))).toEqual(new Set([1, 991]));
  });

  it("does not substitute a different revision or a raw patch on gaps or invalid history", () => {
    expect(requiredVersionNumbers([full(1), delta(3)], new Set([3]))).toBeNull();
    expect(reconstructHistory([full(1), delta(3)], new Set([3]))).toBeNull();
    expect(reconstructHistory([full(1)], new Set([2]))).toBeNull();
    expect(reconstructHistory([full(1), { ...delta(2), snapshot: { name: "not an envelope" } }], new Set([2]))).toBeNull();
  });

  it("rechecks nested visibility after unfollow, strips private character data and preserves restore input", async () => {
    const source = {
      notes: "GM", backstory: { privateNotes: "history" },
      primitiveSlots: [{ primitiveId: 7, name: "hidden" }],
      dependencyPins: [{ kind: "primitive", id: 7, data: { name: "hidden" } }],
      effectLinks: [{ effectId: "e", effect: { primitiveIds: [7] } }],
    };
    read.mockResolvedValueOnce(new Set(["effect:e", "primitive:7"])).mockResolvedValue(new Set(["effect:e"]));
    const [before] = await redactHistoricalPayloads("CHARACTER", [source], "follower", false);
    expect(before).not.toHaveProperty("notes");
    expect(before).not.toHaveProperty("backstory");
    expect(before?.["primitiveSlots"]).toHaveLength(1);
    const [after] = await redactHistoricalPayloads("CHARACTER", [source], "follower", false);
    expect(after).toEqual({ primitiveSlots: [], dependencyPins: [], effectLinks: [{ effectId: "e", effect: { primitiveIds: [] } }] });
    const [owner] = await redactHistoricalPayloads("CHARACTER", [source], "owner", true);
    expect(owner?.["notes"]).toBe("GM");
    expect(owner?.["primitiveSlots"]).toEqual([]);
    expect(source.primitiveSlots).toHaveLength(1);
  });
});
