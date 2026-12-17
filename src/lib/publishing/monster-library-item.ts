import type { EntityKey } from "@/lib/character/workspace/model";
import { bestiaryIdentityColumn } from "@/lib/monsters/profile-filters";
import { bestiarySummary, type BestiaryIdentity } from "@/lib/monsters/profile";
import { monsterArtwork } from "@/lib/monsters/art";
import { sql } from "drizzle-orm";
import { monsters } from "@/db/schema/monsters";
import { mirrorConsequence } from "@/lib/character/mirror-suggestions";
import { mechanicalDescriptionFromModifiers } from "@/lib/primitives/mechanical-rule";
import type { MonsterComponentPin } from "@/lib/monsters/composition";
import type { MonsterReference } from "@/lib/monsters/model";
import type { MonsterSlot } from "@/lib/monsters/resolve";
import type { LibraryCompositionPath, LibraryItem } from "./library-query";
/** Discovery includes the pinned primitive paths used by the shared catalogue card. */
export const monsterLibraryColumns = {
 id:monsters.id,userId:monsters.userId,name:monsters.name,description:monsters.description,
 visibility:monsters.visibility,createdAt:monsters.createdAt,forkedFromId:monsters.forkedFromId,
 version:monsters.version,budget:sql<number>`(${monsters.definition}->>'budget')::integer`,
 profile:bestiaryIdentityColumn(monsters.definition),
 size:sql<string>`${monsters.definition}->>'size'`,
 sourceOrigin:sql<string|null>`${monsters.definition}->>'sourceOrigin'`,
 compositionReferences:sql<MonsterReference[] | null>`${monsters.definition}->'references'`,
 compositionPins:sql<MonsterComponentPin[] | null>`${monsters.definition}->'componentPins'`,
 compositionSlots:sql<MonsterSlot[] | null>`${monsters.definition}->'resolvedSlots'`,
 imageUrl:sql<string|null>`${monsters.definition}->>'imageUrl'`,
};
export type MonsterLibraryRow={id:string;userId:string;name:string;description:string;visibility:"PUBLIC"|"FOLLOWERS_ONLY"|"PRIVATE";createdAt:Date;forkedFromId:string|null;version:number;budget:number;size:string;profile?:BestiaryIdentity|null;compositionReferences?:MonsterReference[]|null;compositionPins?:MonsterComponentPin[]|null;compositionSlots?:MonsterSlot[]|null;imageUrl?:string|null;sourceOrigin?:string|null};
export function monsterLibraryPublication(row: Pick<MonsterLibraryRow, "userId" | "createdAt" | "visibility" | "forkedFromId">) {
  return {
    publishedAt: row.visibility === "PRIVATE" ? null : row.createdAt,
    sourceOrigin: row.forkedFromId
      ? `fork:${row.forkedFromId}`
      : row.userId.startsWith("system:") ? row.userId : null,
  };
}

export function monsterToLibraryItem(row:MonsterLibraryRow):LibraryItem {
 const imageUrl = monsterArtwork(row);
 const compositionPaths: LibraryCompositionPath[] = (row.compositionSlots ?? []).flatMap(slot => (slot.supplyKeys ?? [[`primitive:${slot.primitiveId}`]]).map(chain => ({
   primitiveId: slot.primitiveId, primitiveName: slot.name,
   mechanicalDescription: slot.isMirrored ? mirrorConsequence({...slot,id:slot.primitiveId}) : mechanicalDescriptionFromModifiers([...slot.hardModifiers]) || slot.mechanicalDescription || slot.name,
   quantity: slot.quantity, buCost: slot.buCost,
   path: ["Monster", row.name, ...chain.flatMap(key => [key.split(":")[0]!, slot.supplyNames?.[key] ?? slot.name])],
   containers: chain.filter(key => key.startsWith("capability:") || key.startsWith("effect:")).map(key => ({targetType: key.startsWith("capability:") ? "CAPABILITY" as const : "EFFECT" as const, targetId: key.slice(key.indexOf(":") + 1), name: slot.supplyNames?.[key] ?? key})),
 })));

 return {id:`MONSTER:${row.id}`,targetType:"MONSTER",targetId:row.id,name:row.name,description:row.description,
 compositionPaths, mechanicalDescription:`${row.size.toLowerCase()} · ${row.budget} BU budget`,category:bestiarySummary(row.profile),buCost:row.budget,
 authorId:row.userId,authorUsername:null,authorDisplayName:null,authorAvatarUrl:null,authorIsAdmin:false,
 ...monsterLibraryPublication(row),visibility:row.visibility,versionNumber:row.version,
 likesCount:0,dislikesCount:0,forkCount:0,tags:[],
 imageUrl,iconSource:imageUrl?"UPLOAD":"GAME_ICONS",iconKey:imageUrl?null:"lorc/gluttonous-smile",iconUrl:imageUrl,iconColor:"#ffffff"};
}

/** Older templates are resolved through the same pinned graph as their preview.
 * Access to root rows must already be checked by the calling catalogue query. */
export async function monsterRowsToLibraryItems(rows:MonsterLibraryRow[], viewerId?:string|null):Promise<LibraryItem[]> {
 if (!rows.length) return [];
 const [{ createMonsterPageLoader }, { resolveMonsterComposition }, { readableMonsterComponents }] = await Promise.all([
   import("@/lib/monsters/page-loader"), import("@/lib/monsters/composition"), import("@/lib/monsters/visibility"),
 ]);
 const pageLoader = createMonsterPageLoader(viewerId);
 // Some early imports stored resolved slots instead of graph references.
 // These snapshots cannot grant access to components that are now private.
 const slotKeys = (slot: MonsterSlot): EntityKey[] => [
   `primitive:${slot.primitiveId}`,
   ...[slot.originCapabilityId && `capability:${slot.originCapabilityId}`,
       slot.originEffectId && `effect:${slot.originEffectId}`,
       slot.originHeritageId && `heritage:${slot.originHeritageId}`,
       slot.originItemId && `item:${slot.originItemId}`].filter(Boolean) as EntityKey[],
   ...(slot.supplyKeys ?? []).flat() as EntityKey[],
 ];
 const legacyKeys = new Set(rows.flatMap(row => (row.compositionSlots ?? []).flatMap(slotKeys)));
 const visible = legacyKeys.size ? await readableMonsterComponents([...legacyKeys], viewerId) : new Set<EntityKey>();
 return Promise.all(rows.map(async row => {
   if (row.compositionSlots?.length) {
     const slots = row.compositionSlots.filter(slot => slotKeys(slot).every(key => visible.has(key)));
     return monsterToLibraryItem({ ...row, compositionSlots: slots });
   }
   if (!row.compositionReferences?.length) return monsterToLibraryItem(row);
   try {
     const compositionSlots = await resolveMonsterComposition({
       references: row.compositionReferences,
       ...(row.compositionPins ? { componentPins: row.compositionPins } : {}),
     }, viewerId, undefined, { pageLoader });
     return monsterToLibraryItem({ ...row, compositionSlots });
   } catch {
     // Keep the authorized root visible without disclosing inaccessible components.
     return monsterToLibraryItem(row);
   }
 }));
}
