import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { primitiveVersions } from "@/db/schema";
import { resolvePinnedNode } from "./pinned-versions";
import type { LoadedNode, WorkspaceDefinitionCache } from "./load-nodes";

export function effectivePrimitiveDefinition<P extends Record<string, unknown>>(
  primitive: P, versionId: string | null | undefined, versions: LoadedNode["versions"],
): P {
  if (!versionId) return primitive;
  const effective = resolvePinnedNode("primitive", { row: primitive, links: [], versions }, [versionId]);
  if (effective.row["workspaceVersionIssue"]) {
    // Preserve the saved purchase and its audit identity. The current live
    // permission cannot stand in for an unreadable historical definition.
    return { ...primitive, workspaceVersionIssue: effective.row["workspaceVersionIssue"],
      mechanicalRule: null, mechanicalOutputText: "Check the missing or incomplete pinned rule before use." } as P;
  }
  if (!effective.row["workspacePinnedSnapshot"] && !effective.row["workspaceHistoricalVersion"]) return primitive;
  // Optional mechanics absent in an older snapshot must not leak in from its
  // newer live definition. Identity/audit fields remain the slotted entity's.
  return { ...primitive, ...effective.row, hardModifiers: effective.row["hardModifiers"] ?? [],
    mechanicalRule: effective.row["mechanicalRule"] ?? null,
    mechanicalOutputText: effective.row["mechanicalOutputText"] ?? null,
    consequenceBehavior: effective.row["consequenceBehavior"] ?? null } as P;
}

/** One batched version read for the entire character, including both copies of
 * a definition when separate occurrences intentionally use different pins. */
export async function effectivePrimitiveLinks<P extends Record<string, unknown>, L extends { primitiveId: number; versionId?: string | null; primitive: P }>(
  links: readonly L[], definitions?: WorkspaceDefinitionCache,
): Promise<L[]> {
  const ids = [...new Set(links.filter(link => link.versionId).map(link => link.primitiveId))];
  if (!ids.length) return [...links];
  const grouped = new Map<number, LoadedNode["versions"]>();
  const missing = ids.filter(id => {
    const node = definitions?.get(`primitive:${id}`);
    if (!node) return true;
    grouped.set(id, node.versions);
    return false;
  });
  const rows = missing.length ? await db.select().from(primitiveVersions).where(inArray(primitiveVersions.primitiveId, missing)) : [];
  for (const row of rows) {
    const versions = grouped.get(row.primitiveId) ?? [];
    versions.push({ id: row.id, number: row.versionNumber, latest: row.isLatest, deltaKind: row.deltaKind, snapshot: row.snapshot as Record<string, unknown> });
    grouped.set(row.primitiveId, versions);
  }
  return links.map(link => ({ ...link, primitive: effectivePrimitiveDefinition(link.primitive, link.versionId, grouped.get(link.primitiveId) ?? []) }));
}
