import { auth } from "@clerk/nextjs/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { primitives as p } from "@/db/schema";
import { visibilityCondition } from "@/lib/publishing/library-query";
import { privateJson } from "@/lib/http/private-json";
import { mechanicalDescriptionFromModifiers, renderStoredMechanicalRule } from "@/lib/primitives/mechanical-rule";
import type { HardModifier } from "@/types/swordweave";

export async function GET(request:Request) {
  const params = new URL(request.url).searchParams;
  const {userId} = await auth();
  const mode = params.get("mode");
  if (!userId && mode !== "capability") return privateJson({error:"Please sign in."},{status:401});
  const visible = visibilityCondition("PRIMITIVE",sql`${p.id}`,sql`${p.userId}`,userId ?? undefined,sql`${p.isPublic}`);
  const order = [asc(p.category),asc(p.name),asc(p.id)];
  const summary = {id:p.id,name:p.name,category:p.category,buCost:p.buCost};
  if (mode === "capability") {
    // A restricted die must stay restricted when the paged Library is closed.
    // Avoid loading rule payloads for all domains and tiers.
    const rows = await db.select({...summary,mechanicalOutputText:p.mechanicalOutputText,narrativeRule:p.narrativeRule,
      mechanicalRule:sql<Record<string,unknown> | null>`CASE WHEN ${p.category} IN ('INTENSITY_DICE','OUTPUT') THEN ${p.mechanicalRule} ELSE NULL END`})
      .from(p).where(and(visible,sql`${p.category} IN ('VERB_TIER','RANGE','DOMAIN','OUTPUT','INTENSITY_DICE')`)).orderBy(...order);
    return privateJson({primitives:rows});
  }
  if (mode === "inline") {
    const offset = Number(params.get("offset") ?? 0);
    const q = params.get("q")?.trim() ?? "";
    if (!Number.isSafeInteger(offset) || offset<0 || offset>2147483647 || q.length>256) return privateJson({error:"Invalid search."},{status:400});
    const rows = await db.select({...summary, isPublic:p.isPublic, userId:p.userId,
      description:sql<string>`left(${p.narrativeRule}, 240)`,
      hardModifiers:sql`jsonb_path_query_array(${p.hardModifiers}, '$[0 to 2]')`,
      modifierCount:sql<number>`jsonb_array_length(${p.hardModifiers})`,
      total:sql<number>`count(*) over ()::int`,
    }).from(p).where(and(visible,q ? sql`strpos(lower(concat_ws(' ',${p.name},${p.category},${p.narrativeRule},${p.mechanicalOutputText},${p.hardModifiers}::text)),lower(${q})) > 0` : undefined))
      .orderBy(...order).limit(24).offset(offset);
    return privateJson({primitives:rows.map(({total:_total,...row})=>row), total:rows[0]?.total ?? 0});
  }
  if (mode !== "creation") return privateJson({error:"Unknown picker."},{status:400});
  const id = params.get("id");
  if (id !== null && (!/^[1-9]\d{0,9}$/.test(id) || Number(id)>2147483647)) return privateJson({error:"Invalid primitive."},{status:400});

  // Keep the entire eligible set for seeded package and drawback suggestions.
  // Non-access rows also contribute to quickbuild costs and recovered drafts.
  const choice = id ? sql`true` : sql`(${p.isMirrorable} OR ${p.category} IN ('VERB_TIER','RANGE','DOMAIN','INTENSITY_DICE'))`;
  const rows = await db.select({...summary,costTier:p.costTier,sourceOrigin:p.sourceOrigin,iconSource:p.iconSource,
    iconKey:p.iconKey,iconColor:p.iconColor,iconUrl:p.iconUrl,
    mechanicalOutputText:sql<string>`CASE WHEN ${choice} THEN ${p.mechanicalOutputText} ELSE '' END`,
    narrativeRule:sql<string>`CASE WHEN ${choice} THEN ${p.narrativeRule} ELSE '' END`,
    isMirrorable:p.isMirrorable,mirrorVector:p.mirrorVector,mirrorBuCredit:p.mirrorBuCredit,
    hardModifiers:sql<HardModifier[]>`CASE WHEN ${choice} THEN ${p.hardModifiers} ELSE '[]'::jsonb END`,
    mechanicalRule:sql<Record<string,unknown>>`CASE WHEN ${choice} THEN ${p.mechanicalRule} ELSE '{}'::jsonb END`,
  }).from(p).where(and(visible,id ? eq(p.id,Number(id)) : undefined)).orderBy(...order);
  return privateJson({primitives:rows.map(({mechanicalRule,hardModifiers,...row})=>({
    ...row,
    mechanicalRule:{family:mechanicalRule?.["family"], bindings:mechanicalRule?.["bindings"]},
    ...(row.isMirrorable ? {hardModifiers} : {}),
    mechanicalOutputText: mechanicalRule?.["family"] === "DESCRIPTIVE" ? "" :
      mechanicalDescriptionFromModifiers(hardModifiers as HardModifier[]) || renderStoredMechanicalRule(mechanicalRule) || row.mechanicalOutputText,
  }))});
}
