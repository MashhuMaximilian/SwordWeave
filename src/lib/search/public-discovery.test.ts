import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { GET as exportPrimitives } from "@/app/api/primitives/export/route";
import { listItemTags } from "@/lib/publishing/library-query";
import { searchLibrary } from "./search-service";

const reads = vi.hoisted(() => ({
  filters: [] as SQL[],
  findMany: vi.fn(async (_options: { where: SQL }) => []),
  execute: vi.fn(async (_statement: SQL) => ({ rows: [] })),
}));

vi.mock("@/db/client", () => ({
  db: {
    query: { primitives: { findMany: reads.findMany } },
    execute: reads.execute,
    select: () => {
      const chain = {
        from: () => chain,
        where: (filter: SQL) => { reads.filters.push(filter); return chain; },
        orderBy: () => chain,
        limit: () => chain,
        offset: () => [],
      };
      return chain;
    },
  },
}));

const dialect = new PgDialect();
function expectPublicFilter(filter: SQL) {
  const { sql } = dialect.sqlToQuery(filter);
  expect(sql).toContain("FROM publications");
  expect(sql).toContain("visibility = 'PUBLIC'");
  expect(sql).toContain("unpublished_at IS NULL");
  expect(sql).toContain("NOT EXISTS");
  expect(sql).toContain('"is_public"');
  expect(sql).not.toContain("FOLLOWERS_ONLY");
  return sql;
}

describe("public discovery and portable exports", () => {
  it("uses the publication gate for all six searches and never matches character notes", async () => {
    reads.filters.length = 0;
    await searchLibrary({ query: "sample" });
    expect(reads.filters).toHaveLength(6);
    for (const filter of reads.filters) {
      const sql = expectPublicFilter(filter);
      expect(sql).not.toContain('"notes"');
      expect(sql).not.toContain('"user_id" IS NULL');
    }
  });

  it("restricts item tag counts before grouping", async () => {
    await listItemTags();
    expectPublicFilter(reads.execute.mock.calls[0]![0]);
  });

  it("filters the portable package at query time and disallows stale exports", async () => {
    const response = await exportPrimitives();
    expectPublicFilter(reads.findMany.mock.calls[0]![0].where);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});
