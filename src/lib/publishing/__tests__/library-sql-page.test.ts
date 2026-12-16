import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryLibrary } from "../library-query";

const fixture = vi.hoisted(() => ({ rank: vi.fn(), hydrate: vi.fn(), authors: vi.fn(), engagement: vi.fn() }));
vi.mock("@/db/client", () => ({ db: {
  execute: fixture.rank,
  query: { users: { findMany: fixture.authors } },
  select: () => {
    const chain = { from: () => chain, leftJoin: () => chain,
      where: (where: SQL) => ({ limit: (size: number) => fixture.hydrate(where, size) }) };
    return chain;
  },
} }));
vi.mock("@/lib/engagement/engagement-aggregates", () => ({ resolveEngagementMap: fixture.engagement }));
vi.mock("@/lib/engagement/library-flag-counts", () => ({ loadLibraryFlagCounts: async () => new Map() }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.authors.mockResolvedValue([]);
});

describe("SQL-ranked catalogue pages", () => {
  it("applies access checks twice, resolves ties consistently and only hydrates the requested cards", async () => {
    const tied = ["Zulu", "Aaron", "Teal", "Blue"].map(name => [name, name, 5, 3, 0, 1]);
    fixture.rank.mockResolvedValue({ rows: [{ total: 15, entries: tied }] });
    fixture.hydrate.mockResolvedValue(["Teal", "Blue"].map(name => ({
      name, id: name, userId: "owner", createdAt: new Date(), size: "SMALL", visibility: "PUBLIC", budget: 10,
    })));
    const page = await queryLibrary({ targetType: "MONSTER", viewerClerkId: "viewer", sort: "ENGAGEMENT", minBu: 5, offset: 5, limit: 2 });
    expect(page.items.map(row => row.name)).toEqual(["Blue", "Teal"]);
    expect(page.items[0]?.forkCount).toBe(1);
    expect(page.total).toBe(15);
    expect(fixture.hydrate).toHaveBeenCalledTimes(1);
    expect(fixture.hydrate.mock.calls[0]?.[1]).toBe(2);
    expect(fixture.engagement).not.toHaveBeenCalled();
    const dialect = new PgDialect();
    for (const statement of [fixture.rank.mock.calls[0]?.[0], fixture.hydrate.mock.calls[0]?.[0]]) {
      const query = dialect.sqlToQuery(statement);
      expect(query.sql).toContain("FOLLOWERS_ONLY");
      expect(query.params).toContain("viewer");
    }
  });

  it("keeps ambiguous mechanical matches, hydrates just the page and excludes hidden forks from counts", async () => {
    const metadata = { id: 2, name: "Armor", userId: "owner", createdAt: new Date(), buCost: 4 };
    fixture.rank.mockResolvedValue({ rows: [] });
    fixture.engagement.mockResolvedValue(new Map([["PRIMITIVE:2", { likes: 0, dislikes: 0, forks: 5 }]]));
    const uncertain = ["", "", "METRIC", null, null, "", [], [{ target: "attribute.physical" }], ""];
    fixture.hydrate.mockResolvedValueOnce([
      { ...metadata, uncertain },
      { ...metadata, id: 3, uncertain: ["", "", "METRIC", null, null, "", [], [], ""] },
    ]).mockResolvedValueOnce([{ ...metadata, category: "METRIC", hardModifiers: [], tags: [] }]);
    const result = await queryLibrary({ targetType: "PRIMITIVE", sort: "RECENT", search: "armor physical" });
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({ name: "Armor", forkCount: 0, descendantCount: 0, directForkCount: 0 });
    expect(fixture.hydrate.mock.calls[1]?.[1]).toBe(1);
    expect(fixture.rank).toHaveBeenCalledTimes(2);
    for (const [statement] of fixture.rank.mock.calls) {
      const query = new PgDialect().sqlToQuery(statement);
      expect(query.sql).toContain("JOIN primitives child");
      expect(query.sql).toContain("unpublished_at IS NULL");
      expect(query.sql).toContain("child.is_public");
    }
  });

  it("reports the true total after the final page without resolving cards", async () => {
    fixture.rank.mockResolvedValue({ rows: [{ entries: [], total: 30 }] });
    const result = await queryLibrary({ targetType: "PRIMITIVE", sort: "LIKES", offset: 90 });
    expect(result).toMatchObject({ items: [], total: 30 });
    expect(fixture.hydrate).not.toHaveBeenCalled();
  });
});
