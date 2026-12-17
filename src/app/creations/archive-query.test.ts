import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { archiveFilters, archivePageKeys, initialArchiveFilters } from "./archive-query";

const execute = vi.hoisted(() => vi.fn(async (_query: SQL) => ({ rows: [] as Record<string, unknown>[] })));
vi.mock("@/db/client", () => ({ db: { execute } }));
beforeEach(() => { execute.mockClear(); });

describe("personal archive selection", () => {
  it("filters Bestiary roles and operation before paging the owner's entries", async () => {
    const filters = archiveFilters.parse({ ...initialArchiveFilters("monster"),
      bestiaryNature: "VEHICLE", bestiaryRole: "MOUNT", bestiaryOperation: "MIXED" });
    await archivePageKeys("mine", filters);
    const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0]![0]);
    expect(sql).toContain('FROM "monsters"');
    expect(sql).toContain("t.user_id=");
    expect(sql).toContain("t.definition->'profile'->'roles'");
    expect(params).toEqual(expect.arrayContaining(["mine", "VEHICLE", "MOUNT", "MIXED"]));
    expect(archiveFilters.safeParse({ ...filters, bestiaryRole: "INVALID" }).success).toBe(false);
  });
  it("only requests authorized lookups on the active tab and clamps the last page", async () => {
    execute.mockResolvedValueOnce({ rows: [{ id: "p", target: "PRIMITIVE", kind: "primitive", visibility: "PRIVATE", total: 25 }] });
    const data = await archivePageKeys("mine", { ...initialArchiveFilters("primitive","draft"), page: 5, search: "75%" });
    expect(data).toMatchObject({ total: 25, page: 2, pages: 2 });
    const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0]![0]);
    expect(sql).toContain('FROM "primitives"');
    expect(sql).toContain("t.user_id=");
    expect(sql).toContain("visibility='PRIVATE'");
    expect(sql).toContain("p.unpublished_at");
    expect(sql).toContain("strpos(");
    expect(sql).not.toContain('FROM "effects"');
    expect(sql).not.toContain("hard_modifiers");
    expect(params).toEqual(expect.arrayContaining(["mine", "75%", 24]));
  });
  it("does not fetch mechanics for the encounters or collections panels", async () => {
    for (const type of ["encounter", "collection"]) {
      expect((await archivePageKeys("mine", initialArchiveFilters(type))).refs).toEqual([]);
    }
    expect(execute).not.toHaveBeenCalled();
  });
  it("rejects client-supplied identity and unknown types", () => {
    const defaults = initialArchiveFilters();
    expect(archiveFilters.safeParse({ ...defaults, owner: "other" }).success).toBe(false);
    expect(archiveFilters.safeParse({ ...defaults, type: "unknown" }).success).toBe(false);
  });
});
