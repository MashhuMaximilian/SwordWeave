import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { lexiconFamilies, primitiveMarketClassifications, primitives, users } from "@/db/schema";
import { queryDiscoveryLibrary, visibilityCondition, type LibraryItem, type LibraryTargetType } from "@/lib/publishing/library-query";
import { libraryOrigin } from "@/lib/publishing/library-classification";
import { eligibleMirrorCandidates, mirrorConsequence } from "@/lib/character/mirror-suggestions";
import type { EntityKind } from "../model";
import { quickRuleFromLibrary } from "./quick-rules";
import { mechanicalDescriptionFromModifiers } from "@/lib/primitives/mechanical-rule";
import { normalizeDiscoveryText, type DiscoveryCandidate } from "./matching";

const TYPES: Record<EntityKind, LibraryTargetType[]> = {
  primitive: ["PRIMITIVE"], capability: ["CAPABILITY"], effect: ["EFFECT"], item: ["ITEM"],
  heritage: ["LINEAGE_TEMPLATE", "UPBRINGING_TEMPLATE", "MANIFEST_TEMPLATE"],
};

/** Exhaust the authorized catalog; matching is never confined to the visible UI page. */
export async function loadCompleteLibraryType(targetType: LibraryTargetType, viewerClerkId: string, query = queryDiscoveryLibrary): Promise<LibraryItem[]> {
  const items = await query(targetType, viewerClerkId);
  return [...new Map(items.map((item) => [item.id, item])).values()]
    .sort((a,b) => (a.name ?? "").localeCompare(b.name ?? "") || a.id.localeCompare(b.id));
}

/** One authorized projection replaces the full Library card pipeline and a
 * second read of every rule. Only the quick builder needs authoring seeds.
 * The ranker still sees narrative, mechanics, mirror rules and all origins. */
async function primitiveCandidates(viewer: string, rankingOnly: boolean): Promise<DiscoveryCandidate[]> {
  const rows = await db.select({
    id: primitives.id, name: primitives.name, category: primitives.category,
    mechanicalOutputText: primitives.mechanicalOutputText,
    mechanicalTemplateText: primitives.mechanicalTemplateText,
    narrativeRule: primitives.narrativeRule, hardModifiers: primitives.hardModifiers,
    isMirrorable: primitives.isMirrorable, mirrorVector: primitives.mirrorVector,
    mirrorBuCredit: primitives.mirrorBuCredit, buCost: primitives.buCost, tags: primitives.tags,
    authorId: primitives.userId, sourceOrigin: primitives.sourceOrigin,
    authorIsAdmin: sql<boolean>`coalesce(${users.isAdmin} AND NOT ${users.isAnonymized} AND ${users.deletedAt} IS NULL,false)`,
    familyKey: primitiveMarketClassifications.familyKey, label: lexiconFamilies.label,
    versionNumber: sql<number | null>`(SELECT version_number FROM primitive_versions WHERE primitive_id=${primitives.id} ORDER BY version_number DESC LIMIT 1)`,
    descriptive: sql<boolean>`${primitives.mechanicalRule}->>'family'='DESCRIPTIVE'`,
    ...(rankingOnly ? {} : {
      mechanicalRule: primitives.mechanicalRule,
      costTier: primitives.costTier,
      consequenceBehavior: primitives.consequenceBehavior,
    }),
  }).from(primitives)
    .leftJoin(primitiveMarketClassifications, eq(primitiveMarketClassifications.primitiveId, primitives.id))
    .leftJoin(lexiconFamilies, eq(lexiconFamilies.key, primitiveMarketClassifications.familyKey))
    .leftJoin(users, eq(users.clerkUserId, primitives.userId))
    .where(visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, viewer, sql`${primitives.isPublic}`))
    .orderBy(primitives.name, primitives.id);
  const mirrors = new Set(eligibleMirrorCandidates(rows, Number.MAX_SAFE_INTEGER).map(row => row.id));
  return rows.map(row => {
    const ruleSeed = rankingOnly ? null : quickRuleFromLibrary({
      ...row, costTier: row.costTier ?? "", mechanicalRule: row.mechanicalRule,
    });
    const mechanics = row.descriptive ? "" : mechanicalDescriptionFromModifiers(row.hardModifiers) || row.mechanicalOutputText || row.mechanicalTemplateText || "";
    const structured = JSON.stringify(row.hardModifiers ?? []);
    return {
      key: `primitive:${row.id}`, kind: "primitive", name: row.name,
      description: row.narrativeRule ?? "", mechanicalDescription: mechanics,
      tags: row.tags ?? [], family: row.label ?? row.familyKey ?? row.category,
      structuredRules: rankingOnly ? normalizeDiscoveryText(structured) : structured,
      origin: libraryOrigin(row), cost: row.buCost, versionNumber: row.versionNumber, primitiveCosts: [],
      ...(ruleSeed ? { ruleSeed } : {}),
      ...(mirrors.has(row.id) ? { mirrorCredit: row.mirrorBuCredit ?? row.buCost, mirrorDescription: mirrorConsequence(row) } : {}),
    };
  });
}

export async function loadDiscoveryCatalog(kinds: EntityKind[], viewerClerkId: string, rankingOnly = false): Promise<DiscoveryCandidate[]> {
  const types = [...new Set(kinds.flatMap((kind) => TYPES[kind]))];
  const [atoms, pages] = await Promise.all([
    kinds.includes("primitive") ? primitiveCandidates(viewerClerkId, rankingOnly) : [],
    Promise.all(types.filter(type => type !== "PRIMITIVE").map(type => loadCompleteLibraryType(type, viewerClerkId))),
  ]);
  let items = pages.flat();
  if (!items.length) return atoms;
  // Verify every candidate with the same publication/legacy-public authorizer
  // used by Add. Explicit publication restrictions always take precedence.
  // Batches keep the SQL parameter count bounded for a large Library.
  const allowed = new Set<string>();
  for (let offset = 0; offset < items.length; offset += 250) {
    const batch = items.slice(offset, offset + 250);
    const checks = sql.join(batch.map((item) => sql`SELECT ${item.id}::text AS key, ${visibilityCondition(item.targetType, sql`${item.targetId}`, sql`${item.authorId}`, viewerClerkId)} AS allowed`), sql` UNION ALL `);
    const visible = await db.execute(checks);
    for (const row of visible.rows) if (row["allowed"] === true) allowed.add(String(row["key"]));
  }
  items = items.filter(item => allowed.has(item.id));
  const bundles = items.map((item): DiscoveryCandidate => {
    const kind: EntityKind = item.targetType.endsWith("_TEMPLATE") ? "heritage" : item.targetType.toLowerCase() as EntityKind;
    const nestedRules = item.compositionPaths?.map((path) => `${path.primitiveName}: ${path.mechanicalDescription}`).join("\n") ?? "";
    return {
      key: `${kind}:${item.targetId}`, kind, name: item.name,
      description: item.verboseDescription ?? item.description ?? "",
      mechanicalDescription: item.mechanicalDescription || nestedRules || item.compositionSummary || "",
      tags: item.tags, family: item.familyLabel ?? item.familyKey ?? item.category ?? "",
      structuredRules: rankingOnly && !item.mechanicalDescription ? "" : nestedRules,
      primitiveCosts: item.compositionPaths?.map((leaf) => ({ key: `primitive:${leaf.primitiveId}` as const, cost: leaf.buCost })) ?? [],
      origin: libraryOrigin(item), cost: item.buCost === null ? Number.NaN : Number(item.buCost), versionNumber: item.versionNumber ?? null,
      ...(kind === "heritage" ? { heritageType: item.targetType.replace("_TEMPLATE", "") } : {}),
    };
  });
  return [...atoms, ...bundles];
}
