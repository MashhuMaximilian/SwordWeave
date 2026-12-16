import { db } from "@/db/client";
import { monsters } from "@/db/schema/monsters";
import { monsterLibraryColumns,monsterRowsToLibraryItems } from "@/lib/publishing/monster-library-item";
import { and, eq, inArray } from "drizzle-orm";
import { archivePageKeys, type ArchiveFilters, type ArchiveRef } from "./archive-query";
import {
  builds,
  capabilities,
  characters,
  effects,
  items,
  primitives,
  heritage,
} from "@/db/schema";
import {
  buildToLibraryItem,
  capabilityToLibraryItem,
  characterToLibraryItem,
  effectToLibraryItem,
  itemToLibraryItem,
  primitiveToLibraryItem,
  heritageToLibraryItem,
} from "@/components/sandbox/sandbox-row-mapper";
import { loadCompositionPaths } from "@/lib/publishing/library-query";
import type { LibraryItem } from "@/lib/publishing/library-query";
import { loadLibraryEngagement } from "@/lib/engagement/library-engagement";
import {
  resolveEngagementMap,
  enrichItemsWithEngagement,
} from "@/lib/engagement/engagement-aggregates";


const card = { id: true, name: true, sourceOrigin: true, isPublic: true, iconSource: true, iconKey: true, iconUrl: true, iconColor: true } as const;

export async function loadArchive(
  { clerkUserId: ownerClerkId, internalUserId: currentUserInternalId }: { clerkUserId: string; internalUserId: string | null },
  filters: ArchiveFilters,
) {
  const { refs, ...paging } = await archivePageKeys(ownerClerkId, filters);
  const ids = (kind: ArchiveRef["kind"]) => refs.filter(r => r.kind === kind).map(r => r.id);
  const [primitiveRows, effectRows, capabilityRows, templateRows, itemRows, characterRows, buildRows, monsterRows] =
    await Promise.all([
      ids("primitive").length ? db.query.primitives.findMany({
        columns: { ...card, createdAt: true, category: true, buCost: true, costTier: true, mechanicalOutputText: true,
          narrativeRule: true, tags: true, definitionKind: true, hardModifiers: true, isMirrorable: true, mirrorVector: true, mechanicalTemplateText: true },
        where: and(eq(primitives.userId, ownerClerkId), inArray(primitives.id, ids("primitive").map(Number))),
      }) : [],
      ids("effect").length ? db.query.effects.findMany({
        columns: { ...card, createdAt: true, narrativeDescription: true, tags: true },
        where: and(eq(effects.userId, ownerClerkId), inArray(effects.id, ids("effect"))),
      }) : [],
      ids("capability").length ? db.query.capabilities.findMany({
        columns: { ...card, createdAt: true, type: true, sourceType: true, verboseDescription: true, tags: true },
        where: and(eq(capabilities.userId, ownerClerkId), inArray(capabilities.id, ids("capability"))),
      }) : [],
      ids("template").length ? db.query.heritage.findMany({
        columns: { ...card, createdAt: true, kind: true, description: true, suggestedTraits: true },
        where: and(eq(heritage.userId, ownerClerkId), inArray(heritage.id, ids("template"))),
      }) : [],
      ids("item").length ? db.query.items.findMany({
        columns: { ...card, createdAt: true, itemType: true, rarity: true, buCost: true, description: true, tags: true, slotCost: true, quantity: true },
        where: and(eq(items.userId, ownerClerkId), inArray(items.id, ids("item"))),
      }) : [],
      ids("character").length ? db.query.characters.findMany({
        columns: { id: true, name: true, sourceOrigin: true, isPublic: true, size: true, level: true,
          attrPhysical: true, attrMental: true, attrMagical: true, attrProficient: true },
        where: and(eq(characters.userId, ownerClerkId), inArray(characters.id, ids("character"))),
      }) : [],
      ids("build").length ? db.query.builds.findMany({
        columns: { ...card, description: true, level: true },
        where: and(eq(builds.userId, ownerClerkId), inArray(builds.id, ids("build"))),
      }) : [],
      ids("monster").length ? db.select(monsterLibraryColumns).from(monsters)
        .where(and(eq(monsters.userId,ownerClerkId), inArray(monsters.id, ids("monster")))) : [],
    ]);

  const badges = new Map(refs.map(r => [r.target + ":" + r.id, r.visibility]));
  const visFor = (type: string, id: string) => badges.get(type + ":" + id) ?? "PRIVATE";

  // Build items WITHOUT engagement first so we can resolve the engagement
  // map keyed by the same composite IDs the mappers emit
  // (`<TYPE>:<id>`). LibraryItem `authorId` is always the current user on
  // this page (we filter by userId above), so the follow bar is hidden.
  const baseItems: LibraryItem[] = [
    ...primitiveRows.map((r) => primitiveToLibraryItem(r, visFor("PRIMITIVE", String(r.id)))),
    ...effectRows.map((r) => effectToLibraryItem(r, visFor("EFFECT", r.id))),
    ...capabilityRows.map((r) => capabilityToLibraryItem(r, visFor("CAPABILITY", r.id))),
    ...templateRows.map((r) => {
      const t =
        r.kind === "LINEAGE"
          ? "LINEAGE_TEMPLATE"
          : r.kind === "UPBRINGING"
            ? "UPBRINGING_TEMPLATE"
            : "MANIFEST_TEMPLATE";
      return heritageToLibraryItem(r, visFor(t, r.id));
    }),
    ...itemRows.map((r) => itemToLibraryItem(r, visFor("ITEM", r.id))),
    ...characterRows.map((r) => characterToLibraryItem(r, visFor("CHARACTER", r.id))),
    ...buildRows.map((r) => buildToLibraryItem(r, visFor("BUILD_TEMPLATE", r.id))),
    ...await monsterRowsToLibraryItems(monsterRows,ownerClerkId),
  ];

  const pathMaps = await Promise.all([
    loadCompositionPaths("CAPABILITY", capabilityRows.map(row => row.id), ownerClerkId),
    loadCompositionPaths("EFFECT", effectRows.map(row => row.id), ownerClerkId),
    loadCompositionPaths("ITEM", itemRows.map(row => row.id), ownerClerkId),
    loadCompositionPaths("HERITAGE", templateRows.map(row => row.id), ownerClerkId),
  ]);
  for (const item of baseItems) {
    const index = item.targetType === "CAPABILITY" ? 0 : item.targetType === "EFFECT" ? 1 : item.targetType === "ITEM" ? 2 : item.targetType.endsWith("_TEMPLATE") && item.targetType !== "BUILD_TEMPLATE" ? 3 : -1;
    if (index < 0) continue;
    const paths = pathMaps.at(index)?.get(item.targetId) ?? [];
    item.compositionPaths = paths;
    // The sandbox card charges only direct primitive links. Reuse the
    // permission-checked paths instead of fetching the same primitives again.
    if (item.targetType === "EFFECT" || item.targetType === "CAPABILITY") {
      const direct = paths.filter(path => !path.containers.length);
      item.buCost = direct.length ? direct.reduce((sum, path) => sum + Math.abs(path.buCost * path.quantity), 0) : null;
    }
  }

  // Fetch engagement state for the user AND the count aggregates in
  // parallel. Both depend on baseItems (for IDs + author IDs) but
  // don't depend on each other.
  const [engagement, engagementCounts] = await Promise.all([
    loadLibraryEngagement(
      currentUserInternalId,
      baseItems.map((it) => ({
        id: it.id,
        targetType: it.targetType,
        targetId: it.targetId,
        authorId: it.authorId,
      })),
    ),
    resolveEngagementMap(baseItems.map((it) => it.id)),
  ]);

  const allItems: LibraryItem[] = enrichItemsWithEngagement(
    baseItems,
    engagementCounts,
  );

  const cards = new Map(allItems.map(item => [item.id, item]));
  const ordered = refs.flatMap(r => {
    const card = cards.get(r.target + ":" + r.id);
    return card ? [card] : [];
  });
  return { ...paging, items: ordered, engagement };
}
