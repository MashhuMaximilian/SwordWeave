import { NextResponse } from "next/server";
import { asc, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { primitives } from "@/db/schema";
import { visibilityCondition } from "@/lib/publishing/library-query";
import {
  createPrimitivePackage,
  type PrimitivePackageRecord,
} from "@/lib/packages/primitive-package";

export const dynamic = "force-dynamic";

export async function GET() {
  // This portable package is public. Do not include owner or follower grants.
  const rows = await db.query.primitives.findMany({
    where: visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, undefined, sql`${primitives.isPublic}`),
    columns: {
      name: true, category: true, costTier: true, buCost: true,
      mechanicalOutputText: true, mechanicalRule: true, narrativeRule: true,
      isMirrorable: true, mirrorVector: true, mirrorBuCredit: true,
      mirrorEligibilityNotes: true, hardModifiers: true,
    },
    orderBy: [asc(primitives.category), asc(primitives.name)],
  });

  const records: PrimitivePackageRecord[] = rows.map((primitive) => ({
    name: primitive.name,
    category: primitive.category,
    costTier: primitive.costTier,
    buCost: primitive.buCost,
    mechanicalOutputText: primitive.mechanicalOutputText,
    mechanicalRule: primitive.mechanicalRule as unknown as PrimitivePackageRecord["mechanicalRule"],
    narrativeRule: primitive.narrativeRule,
    isPublic: true,
    isMirrorable: primitive.isMirrorable,
    mirrorVector: primitive.mirrorVector,
    mirrorBuCredit: primitive.mirrorBuCredit,
    mirrorEligibilityNotes: primitive.mirrorEligibilityNotes,
    hardModifiers: primitive.hardModifiers,
  }));

  return NextResponse.json(createPrimitivePackage(records), { headers: { "Cache-Control": "no-store" } });
}
