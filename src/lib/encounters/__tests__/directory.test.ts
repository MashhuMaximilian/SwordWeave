import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { listEncounterDirectory } from "../directory";
import { rosterRevision } from "../run-poll";

const execute = vi.hoisted(() => vi.fn(async (_query: SQL) => ({ rows: [] as Record<string, unknown>[] })));
vi.mock("@/db/client", () => ({ db: { execute } }));

describe("encounter directory and run visibility", () => {
  it("keeps unavailable equipment costs unknown, distinguishing them from empty rosters", async () => {
    const row = { id:"x",name:"Encounter", owner_id:"gm", updated_at:new Date().toISOString(),visibility:"PUBLIC",revision:1,run_count:0 };
    execute.mockResolvedValueOnce({ rows: [row, {...row,templates:2,creatures:4,enemy_bu:"80",unavailable:true,item_bu:null}] });
    const [empty, missing] = await listEncounterDirectory("viewer");
    expect(empty).toMatchObject({ enemyItemBu: 0, enemyBu: 0, creatureCount: 0 });
    expect(missing).toMatchObject({ enemyItemBu: null, enemyBu: 80, creatureCount: 4, unavailable: true });
    const { sql } = new PgDialect().sqlToQuery(execute.mock.calls[0]![0]);
    expect(sql).toContain("v.id=p.version_id AND v.monster_id=p.template_id");
    expect(sql).toContain("m.visibility='FOLLOWERS_ONLY'");
    expect(sql).toContain("PARTITION BY slot->>'dependencyKey' ORDER BY ord");
    expect(sql).not.toContain("'definition',");
  });

  it("checks ownership even on a compact read and distinguishes unsupported legacy copies", async () => {
    execute.mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[{stamp:null}]}).mockResolvedValueOnce({rows:[{stamp:"fresh"}]});
    expect(await rosterRevision("viewer","run")).toBeUndefined();
    expect(await rosterRevision("gm","run")).toBeNull();
    expect(await rosterRevision("gm","run")).toBe("fresh");
    const { sql } = new PgDialect().sqlToQuery(execute.mock.calls.at(-1)![0]);
    expect(sql).toContain("r.owner_id=");
    expect(sql).toContain("s.revision");
    expect(sql).toContain("sh.revoked_at IS NULL");
  });
});
