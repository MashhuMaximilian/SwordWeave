import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db/client";
import { primitiveVersions, capabilityVersions, effectVersions, characterVersions, itemVersions, heritageVersions } from "@/db/schema";
import { reconstructVersion, type VersionPayload } from "./delta";

export function versionSource(type: string, id: string | number) {
  switch (type) {
    case "PRIMITIVE": return { table: primitiveVersions, parent: primitiveVersions.primitiveId, id: Number(id) };
    case "EFFECT": return { table: effectVersions, parent: effectVersions.effectId, id: String(id) };
    case "CAPABILITY": return { table: capabilityVersions, parent: capabilityVersions.capabilityId, id: String(id) };
    case "ITEM": return { table: itemVersions, parent: itemVersions.itemId, id: String(id) };
    case "CHARACTER": return { table: characterVersions, parent: characterVersions.characterId, id: String(id) };
    case "TEMPLATE": case "LINEAGE_TEMPLATE": case "UPBRINGING_TEMPLATE": case "MANIFEST_TEMPLATE":
      return { table: heritageVersions, parent: heritageVersions.templateId, id: String(id) };
    default: throw new Error("Unsupported version type");
  }
}

export class BrokenVersionChain extends Error {}

/** Caller must authorize the live root and check child permissions before use. */
export async function selectedVersion(type: string, targetId: string | number, version: number) {
  const { table, parent, id } = versionSource(type, targetId);
  const [base] = await db.select({ versionNumber: table.versionNumber }).from(table)
    .where(and(eq(parent, id), lte(table.versionNumber, version), eq(table.deltaKind, "FULL")))
    .orderBy(desc(table.versionNumber)).limit(1);
  if (!base) return null;
  const chain = await db.select({
    id: table.id, versionNumber: table.versionNumber, publishedAt: table.publishedAt,
    deltaKind: table.deltaKind, snapshot: table.snapshot,
  }).from(table).where(and(eq(parent, id), gte(table.versionNumber, base.versionNumber), lte(table.versionNumber, version)))
    .orderBy(asc(table.versionNumber)).limit(501);
  if (chain.length > 500) throw new BrokenVersionChain();
  const selected = chain.at(-1);
  if (!selected || selected.versionNumber !== version) return null;
  if (chain.some((row, i) => row.versionNumber !== base.versionNumber + i)) throw new BrokenVersionChain();
  try {
    let payload = reconstructVersion(chain.map(row => ({
      versionNumber: row.versionNumber,
      payload: (row.deltaKind === "FULL" ? { kind: "FULL", data: row.snapshot ?? {} }
        : { kind: "DELTA", patch: row.snapshot ?? {} }) as VersionPayload,
    })), version);
    if ("id" in payload && payload["data"] && typeof payload["data"] === "object" && !Array.isArray(payload["data"])) {
      payload = payload["data"] as Record<string, unknown>;
    }
    return { id: selected.id, versionNumber: version, publishedAt: selected.publishedAt, payload };
  } catch {
    throw new BrokenVersionChain();
  }
}
