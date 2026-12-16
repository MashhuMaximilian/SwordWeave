import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, inTransaction } from "@/db/client";
import { checkReadCancelled, recordCache } from "@/lib/operations/route-usage";
import type { LibraryQuery } from "./library-query";

interface Entry { until: number; value: Promise<unknown> }
export function summaryCache(revision: () => Promise<string>, capacity = 64, ttl = 30000) {
  const entries = new Map<string, Entry>();
  return async function read<T>(id: string, load: () => Promise<T>): Promise<T> {
    checkReadCancelled();
    const version = await revision();
    const key = createHash("sha256").update(JSON.stringify([1, version, id])).digest("hex");
    const now = Date.now();
    const found = entries.get(key);
    if (found && found.until > now) {
      recordCache(found.until === Infinity ? "coalesced" : "hits");
      return structuredClone(await found.value as T);
    }
    if (entries.size >= capacity) entries.delete(entries.keys().next().value!);
    recordCache("misses");
    const entry: Entry = { until: Infinity, value: Promise.resolve().then(load) };
    entries.set(key, entry);
    try {
      const result = await entry.value as T;
      if (Buffer.byteLength(JSON.stringify(result)) > 256000 || await revision() !== version) {
        if (entries.get(key) === entry) entries.delete(key);
      } else {
        entry.until = Date.now() + ttl;
      }
      return structuredClone(result);
    } catch (error) {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    }
  };
}

// A PostgreSQL snapshot includes both the transaction horizon and unfinished
// transactions. Any committed writer (including direct SQL) changes one of
// them. Pay one tiny read per hit so a revocation can't wait for the TTL.
const shared = summaryCache(async () => {
  const result = await db.execute<{ revision: string }>(sql`SELECT pg_current_snapshot()::text AS revision`);
  if (!result.rows[0]?.revision) throw new Error("Missing catalogue revision");
  return result.rows[0].revision;
});

export function publicSummary<T>(kind: "categories" | "tags" | "tiers" | "cards", filter: LibraryQuery | string, load: () => Promise<T>) {
  checkReadCancelled();
  if (process.env["SW_HOSTING"] !== "hetzner" || process.env["SW_PUBLIC_CACHE"] === "off" ||
      (typeof filter !== "string" && (
        filter.viewerClerkId || filter.collectionId || filter.authorClerkId || filter.authorUsername ||
        filter.search || filter.atelierGroup || filter.mirrorableOnly ||
        (filter.visibility && filter.visibility !== "PUBLIC") ||
        (filter.targetType !== "PRIMITIVE" && filter.targetType !== "MONSTER")
      )) || inTransaction()) return load();
  const id = JSON.stringify([kind, filter]);
  return id.length > 1500 ? load() : shared(id, load);
}
