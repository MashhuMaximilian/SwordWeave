import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { countLibraryShelves, queryLibrary } from "../library-query";

const fixture = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>[]>(),
  reads: [] as { table: string; columns: string[]; returned: number }[],
  count: vi.fn(),
  resolveMonster: vi.fn(),
  listEncounters: vi.fn(),
}));

vi.mock("@/db/client", () => ({
  db: {
    query: { users: { findMany: async () => [] } },
    $count: (table: Parameters<typeof getTableName>[0], where: SQL) =>
      fixture.count(getTableName(table), new PgDialect().sqlToQuery(where)),
    select: (columns: Record<string, unknown>) => ({
      from: (table: Parameters<typeof getTableName>[0]) => ({
        where: (where: SQL) => ({
          limit: async (limit: number) => {
            const name = getTableName(table);
            const query = new PgDialect().sqlToQuery(where);
            const ids = query.sql.includes("::text IN") ? new Set(query.params) : null;
            const rows = (fixture.rows.get(name) ?? [])
              .filter(row => !ids || ids.has(row["id"]))
              .slice(0, limit);
            const keys = Object.keys(columns);
            fixture.reads.push({ table: name, columns: keys, returned: rows.length });
            return rows.map(row => Object.fromEntries(keys.map(key => [key, row[key]])));
          },
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/monsters/composition", () => ({
  resolveMonsterComposition: fixture.resolveMonster,
}));
vi.mock("@/lib/encounters/directory", () => ({
  listEncounterDirectory: fixture.listEncounters,
}));
vi.mock("@/lib/engagement/engagement-aggregates", () => ({
  resolveEngagementMap: async () => new Map(),
}));
vi.mock("@/lib/engagement/library-flag-counts", () => ({
  loadLibraryFlagCounts: async () => new Map(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.rows.clear();
  fixture.reads.length = 0;
  fixture.resolveMonster.mockResolvedValue([]);
});

function monsterRow(index: number) {
  return {
    id: `monster-${index}`,
    userId: "author",
    name: `Monster ${index}`,
    description: "Guards the grove",
    createdAt: new Date("2026-10-01"),
    visibility: "PUBLIC",
    version: 1,
    size: "MEDIUM",
    budget: index + 10,
    compositionReferences: [{ kind: "PRIMITIVE", id: index + 1 }],
    compositionPins: [],
    compositionSlots: null,
    forkedFromId: null,
  };
}

describe("catalogue detail reads", () => {
  it("counts shelves without fetching cards, using viewer-dependent visibility gates", async () => {
    const counts = new Map([["characters", 3], ["monsters", 100], ["encounters", 20]]);
    fixture.count.mockImplementation(async (table: string) => counts.get(table));

    await expect(countLibraryShelves("viewer")).resolves.toEqual({
      charactersCount: 3, monstersCount: 100, encountersCount: 20,
    });
    expect(fixture.count).toHaveBeenCalledTimes(3);
    for (const [, query] of fixture.count.mock.calls) {
      expect(query.sql).toContain("'PUBLIC'");
      expect(query.sql).toContain("'FOLLOWERS_ONLY'");
      expect(query.params).toContain("viewer");
    }
    expect(fixture.reads).toEqual([]);
    expect(fixture.resolveMonster).not.toHaveBeenCalled();
    expect(fixture.listEncounters).not.toHaveBeenCalled();
  });

  it("sorts and filters by monster budget before resolving the selected page", async () => {
    fixture.rows.set("monsters", Array.from({ length: 100 }, (_, index) => monsterRow(index)));
    const result = await queryLibrary({
      targetType: "MONSTER", sort: "BU_DESC", minBu: 30, limit: 2, offset: 1,
    });

    expect(result.total).toBe(80);
    expect(result.items.map(item => [item.targetId, item.buCost])).toEqual([
      ["monster-98", 108], ["monster-97", 107],
    ]);
    expect(fixture.reads.map(read => read.returned)).toEqual([100, 2]);
    expect(fixture.reads[0]?.columns).not.toContain("compositionReferences");
    expect(fixture.reads[1]?.columns).toContain("compositionReferences");
    expect(fixture.resolveMonster).toHaveBeenCalledTimes(2);
  });

  it("includes the mechanics of legacy monsters in a text search", async () => {
    fixture.rows.set("monsters", [monsterRow(0), monsterRow(1)]);
    fixture.resolveMonster.mockImplementation(async ({ references }) => [{
      primitiveId: references[0].id,
      name: references[0].id === 1 ? "Earthsense" : "Climb",
      mechanicalDescription: "Detect movement",
      hardModifiers: [],
      quantity: 1,
      buCost: 1,
    }]);

    const result = await queryLibrary({ targetType: "MONSTER", search: "Monster Earthsense", limit: 1 });
    expect(result.items.map(item => item.targetId)).toEqual(["monster-0"]);
    expect(fixture.resolveMonster).toHaveBeenCalledTimes(2);
  });

  it("preserves private draft dates, system attribution, and forks during staging", async () => {
    fixture.rows.set("monsters", [
      { ...monsterRow(0), userId: "system:bestiary", createdAt: new Date("2026-10-01") },
      { ...monsterRow(1), forkedFromId: "source", createdAt: new Date("2026-10-02") },
      { ...monsterRow(2), visibility: "PRIVATE", userId: "viewer", createdAt: new Date("2026-10-03") },
    ]);

    const recent = await queryLibrary({ targetType: "MONSTER", viewerClerkId: "viewer", sort: "RECENT", limit: 3 });
    expect(recent.items.map(item => item.targetId)).toEqual(["monster-1", "monster-0", "monster-2"]);
    const system = await queryLibrary({ targetType: "MONSTER", viewerClerkId: "viewer", origin: "system", limit: 1 });
    expect(system.items.map(item => item.targetId)).toEqual(["monster-0"]);
  });

  it("loads pinned summaries only for encounters on the selected page", async () => {
    fixture.rows.set("encounters", Array.from({ length: 20 }, (_, index) => ({
      id: `encounter-${index}`, name: `Encounter ${index}`, userId: "author",
      createdAt: new Date(Date.UTC(2026, 9, index + 1)),
    })));
    fixture.listEncounters.mockImplementation(async (_viewer, { ids }) => ids.map((id: string) => ({
      id, name: "Encounter", ownerId: "author", updatedAt: "2026-10-19T00:00:00.000Z",
      note: "", creatureCount: 1, enemyBu: 9, enemyItemBu: null, visibility: "PUBLIC",
      ...(id === "encounter-17" ? { opposition: { externalBu: 18 } } : {}),
    })));

    const result = await queryLibrary({ targetType: "ENCOUNTER", sort: "RECENT", limit: 2, offset: 1 });
    expect(result.total).toBe(20);
    expect(result.items.map(item => item.targetId)).toEqual(["encounter-18", "encounter-17"]);
    expect(fixture.listEncounters).toHaveBeenCalledTimes(1);
    expect(fixture.listEncounters).toHaveBeenCalledWith(null, {
      ids: ["encounter-17", "encounter-18"], limit: 100,
    });
    expect(result.items[0]?.mechanicalDescription).toBe("1 entry · 9 base BU");
    expect(result.items[1]?.mechanicalDescription).toBe("1 entry · 9 base BU + 18 External BU");
  });
});
