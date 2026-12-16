import { checkReadCancelled } from "@/lib/operations/route-usage";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { capabilities, effects, heritage, items, primitives, primitiveMarketClassifications } from "@/db/schema";
import { visibilityCondition } from "@/lib/publishing/library-query";
import { bulkResolveLatestVersionNumbers, type VersionRef } from "@/lib/versions/bulk-resolve-latest-version-numbers";
import { getVersionPayload, type ReconstructableType } from "@/lib/versions/version-payload";
import { canLoadAtelierHistory } from "./atelier-public-catalog";

export const entryKinds = ["primitive", "effect", "capability", "heritage", "item", "mechanics"] as const;
export type EntryKind = (typeof entryKinds)[number];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function validEntryId(kind: EntryKind, id: string) {
  return (kind !== "primitive" && uuid.test(id)) ||
    ((kind === "mechanics" || kind === "primitive") && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647);
}

// Only restore editor fields. A historical snapshot cannot supply a new owner,
// publicity, audit data, dependency payload, or a stale visibility decision.
const fields = ["name", "category", "costTier", "buCost", "definitionKind", "bindingSchema",
  "bindings", "mechanicalRule", "mechanicalTemplateText", "mechanicalOutputText", "narrativeRule",
  "isMirrorable", "mirrorVector", "mirrorBuCredit", "mirrorEligibilityNotes", "consequenceBehavior",
  "hardModifiers", "tags", "iconSource", "iconKey", "iconUrl", "iconColor", "verboseDescription",
  "type", "sourceType", "narrativeDescription", "description", "imageUrl", "suggestedTraits",
  "defaultSize", "itemType", "size", "slotCost", "quantity", "rarity", "isTwoHanded",
  "isConsumable", "actsAsFocus", "isNotEquippable"];

export function overlayEntry<T extends object>(row: T, snapshot: Record<string, unknown>): T {
  const clean: Record<string, unknown> = Object.fromEntries(Object.entries(row));
  for (const key of fields) if (Object.hasOwn(row, key) && Object.hasOwn(snapshot, key)) clean[key] = snapshot[key];
  for (const kind of ["primitive", "capability", "effect"] as const) {
    const key = kind + "Links";
    if (!(key in clean)) continue;
    const slotData = snapshot[kind + "Slots"] ?? snapshot[key] ?? snapshot[kind + "Ids"];
    if (!Array.isArray(slotData)) continue;
    clean[key] = slotData.flatMap((slot, sortOrder) => {
      const record = slot && typeof slot === "object" ? slot : {};
      const id = record[kind+"Id"] ?? record.id ?? slot;
      if (!validEntryId(kind, String(id))) return [];
      return [{
        [kind+"Id"]: kind === "primitive" ? Number(id) : String(id),
        sortOrder, quantity: record.quantity ?? 1, notes: record.notes ?? null,
        slotLabel: record.slotLabel ?? null, isMirrored: record.isMirrored === true,
        role: record.role ?? "OTHER", targetWho: record.targetWho ?? "self",
      }];
    });
  }
  return clean as T;
}

const common = {
  id:true, userId:true, name:true, isPublic:true, sourceOrigin:true, tags:true,
  iconSource:true, iconKey:true, iconUrl:true, iconColor:true,
} as const;

const primitiveFields = {
  ...common, category:true, costTier:true, buCost:true, definitionKind:true, bindingSchema:true,
  bindings:true, mechanicalRule:true, mechanicalTemplateText:true, mechanicalOutputText:true,
  narrativeRule:true, isMirrorable:true, mirrorVector:true, mirrorBuCredit:true,
  mirrorEligibilityNotes:true, hardModifiers:true, consequenceBehavior:true,
} as const;

// At most one root. Read only the edges of visible parents, then batch one
// authorized row query per reachable kind. Never return unresolved edge IDs.
export async function readAtelierEntry(kind: EntryKind, id: string, viewer: string | null, version?: number) {
  return readGraph(kind,id,viewer,version);
}

// A guest can shuffle a new creature before opening any cards. Sample only
// the requested kinds, once for all three proposals. Dependencies are
// authorized again by the same graph loader used for a single card.
export async function readGuestShuffle(budget:number, primitive:boolean, capability:boolean) {
  const [parts,caps] = await Promise.all([
    primitive ? db.select({id:primitives.id}).from(primitives)
      .where(and(sql`${primitives.buCost} BETWEEN 1 AND ${budget}`,
        visibilityCondition("PRIMITIVE",sql`${primitives.id}`,sql`${primitives.userId}`,undefined,sql`${primitives.isPublic}`)))
      .orderBy(sql`random()`).limit(18) : [],
    capability ? db.select({id:capabilities.id}).from(capabilities)
      .where(visibilityCondition("CAPABILITY",sql`${capabilities.id}`,sql`${capabilities.userId}`,undefined,sql`${capabilities.isPublic}`))
      .orderBy(sql`random()`).limit(12) : [],
  ]);
  return readGraph("mechanics","",null,undefined,parts,caps);
}

async function readGraph(kind: EntryKind, id: string, viewer: string | null, version?: number,
  sampledParts:{id:number}[]=[], sampledCaps:{id:string}[]=[]) {
  const user = viewer ?? undefined;
  const root = validEntryId(kind, id) ? kind : null;
  const restore = async <T extends {id:string|number}>(rows:T[], type:ReconstructableType) => {
    const row = rows[0];
    if (row && String(row.id) === id && version && Number.isSafeInteger(version) && version > 0 &&
        version <= 2147483647 && canLoadAtelierHistory(viewer, true)) {
      const history = await getVersionPayload(type, id, version);
      if (history) return [overlayEntry(row, history.payload)];
    }
    return rows;
  };
  checkReadCancelled();
  const rawHeritage = root === "heritage" ? await db.query.heritage.findMany({
    columns: {...common, kind:true, description:true, suggestedTraits:true, imageUrl:true, defaultSize:true},
    where: and(eq(heritage.id,id), visibilityCondition(sql`(${heritage.kind}::text || '_TEMPLATE')::publish_target_type`,
      sql`${heritage.id}`,sql`${heritage.userId}`,user,sql`${heritage.isPublic}`)),
    with:{ primitiveLinks:true, capabilityLinks:true },
  }) : [];
  const heritages = rawHeritage[0] ? await restore(rawHeritage, `${rawHeritage[0].kind}_TEMPLATE`) : [];
  const gear = root === "item" ? await restore(await db.query.items.findMany({
    columns: {...common, description:true, size:true, itemType:true, rarity:true, buCost:true, slotCost:true,
      quantity:true, isTwoHanded:true, isConsumable:true, actsAsFocus:true, isNotEquippable:true},
    where:and(eq(items.id,id),visibilityCondition("ITEM",sql`${items.id}`,sql`${items.userId}`,user,sql`${items.isPublic}`)),
    with:{primitiveLinks:true,effectLinks:true,capabilityLinks:true},
  }),"ITEM") : [];

  const ambiguous = root === "mechanics" && uuid.test(id);
  const capIds = new Set([...gear, ...heritages].flatMap(row => row.capabilityLinks.map(link => link.capabilityId)));
  for (const cap of sampledCaps) capIds.add(cap.id);
  if (root === "capability" || ambiguous) capIds.add(id);
  checkReadCancelled();
  const caps = capIds.size ? await restore(await db.query.capabilities.findMany({
    columns:{...common, type:true,sourceType:true,verboseDescription:true},
    where:and(inArray(capabilities.id,[...capIds]),visibilityCondition("CAPABILITY",sql`${capabilities.id}`,sql`${capabilities.userId}`,user,sql`${capabilities.isPublic}`)),
    with:{ primitiveLinks:true,effectLinks:true },
  }),"CAPABILITY") : [];
  const effectIds = new Set([...gear,...caps].flatMap(row => row.effectLinks.map(link => link.effectId)));
  if (root === "effect" || (ambiguous && !caps.length)) effectIds.add(id);
  checkReadCancelled();
  const effs = effectIds.size ? await restore(await db.query.effects.findMany({
    columns:{...common,narrativeDescription:true},
    where:and(inArray(effects.id,[...effectIds]),visibilityCondition("EFFECT",sql`${effects.id}`,sql`${effects.userId}`,user,sql`${effects.isPublic}`)),
    with:{ primitiveLinks:true },
  }),"EFFECT") : [];
  const pids = new Set([...gear,...heritages,...caps,...effs].flatMap(row => row.primitiveLinks.map(link => link.primitiveId)));
  for (const part of sampledParts) pids.add(part.id);
  if (root === "primitive" || (root === "mechanics" && !ambiguous)) pids.add(Number(id));
  checkReadCancelled();
  const parts = pids.size ? await restore(await db.query.primitives.findMany({
    columns:primitiveFields,
    where:and(inArray(primitives.id,[...pids]),visibilityCondition("PRIMITIVE",sql`${primitives.id}`,sql`${primitives.userId}`,user,sql`${primitives.isPublic}`)),
    orderBy:[asc(primitives.category),asc(primitives.name),asc(primitives.id)],
  }),"PRIMITIVE") : [];

  const refs:VersionRef[] = [];
  for (const [kind,rows] of [["primitive",parts],["effect",effs],["capability",caps],["item",gear],["heritage",heritages]] as const) {
    for (const row of rows) refs.push({kind,id:row.id});
  }
  checkReadCancelled();
  const [versions,classifications] = await Promise.all([
    bulkResolveLatestVersionNumbers(refs),
    parts.length ? db.select({id:primitiveMarketClassifications.primitiveId,family:primitiveMarketClassifications.familyKey})
      .from(primitiveMarketClassifications).where(inArray(primitiveMarketClassifications.primitiveId,parts.map(p=>p.id))) : [],
  ]);
  const family = new Map(classifications.map(r=>[r.id,r.family]));
  const primitiveRows = parts.map(p=>({...p, familyKey:family.get(p.id) ?? null}));
  const primitiveMap = new Map(primitiveRows.map(p=>[p.id,p]));
  function attachPrimitives<L extends {primitiveId:number;sortOrder:number}>(links:L[]) {
    return links.slice().sort((a,b)=>a.sortOrder-b.sortOrder).flatMap(link=>{
      const primitive = primitiveMap.get(link.primitiveId);
      return primitive ? [{...link,primitive,versionNumber:versions.get(`primitive:${primitive.id}`) ?? 1}] : [];
    });
  }
  const effectRows = effs.map(r=>({...r,primitiveLinks:attachPrimitives(r.primitiveLinks)}));
  const effectMap = new Map(effectRows.map(r=>[r.id,r]));
  function attachEffects<L extends {effectId:string;sortOrder:number}>(links:L[]) {
    return links.slice().sort((a,b)=>a.sortOrder-b.sortOrder).flatMap(link=>{
      const effect = effectMap.get(link.effectId);
      return effect ? [{...link,effect,versionNumber:versions.get(`effect:${effect.id}`) ?? 1}] : [];
    });
  }
  const capabilityRows = caps.map(r=>({...r,primitiveLinks:attachPrimitives(r.primitiveLinks),effectLinks:attachEffects(r.effectLinks)}));
  const capabilityMap = new Map(capabilityRows.map(r=>[r.id,r]));
  function attachCapabilities<L extends {capabilityId:string}>(links:L[]) {
    return links.flatMap(link=>{
      const capability = capabilityMap.get(link.capabilityId);
      return capability ? [{...link,capability,versionNumber:versions.get(`capability:${capability.id}`) ?? 1}] : [];
    });
  }
  const itemRows = gear.map(r=>({...r,primitiveLinks:attachPrimitives(r.primitiveLinks),effectLinks:attachEffects(r.effectLinks),capabilityLinks:attachCapabilities(r.capabilityLinks)}));
  const heritageRows = heritages.map(r=>({...r,primitiveLinks:attachPrimitives(r.primitiveLinks),capabilityLinks:attachCapabilities(r.capabilityLinks)}));
  return {primitives:primitiveRows, effects:effectRows, capabilities:capabilityRows, heritage:heritageRows, items:itemRows,
    versionMap:Object.fromEntries(versions)};
}

export type AtelierEntry = Awaited<ReturnType<typeof readAtelierEntry>>;
